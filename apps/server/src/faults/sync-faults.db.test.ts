/**
 * Sync under faults: a week apart with both sides busy, power and line lost at every step, the
 * same thing delivered again, a wrong clock, and a cloud put back from a backup.
 */
import { newId } from '@clinickel/core';
import { applyChanges, findBrokenAuditEntries, type Database } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setOpeningHours } from '../identity/setup.ts';
import { addStaff } from '../identity/commands.ts';
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute } from '../pipeline/command.ts';
import { syncOnce, type CloudLink } from '../sync/exchange.ts';
import {
  clinicId,
  cloudApp,
  connectTo,
  contents,
  edit,
  logEntries,
  nameOf,
  newPatient,
  owner,
  register,
  startPair,
} from '../sync/testing.ts';

const SLOW = 180_000;

let cloud: TestDatabase;
let hub: TestDatabase;
let link: CloudLink;
let key: string;

const sync = () => syncOnce(hub.database, clinicId, link);
const broken = (at: TestDatabase) => at.database.withTenant(clinicId, findBrokenAuditEntries);

/** Hub and cloud hold the same records and the same log, and nothing is waiting. */
async function expectSame() {
  // Twice: repairs made by one side reach the other on the next round.
  await sync();
  expect((await sync()).held).toBe(0);
  expect(await contents(hub)).toEqual(await contents(cloud));
  expect(await logEntries(hub)).toEqual(await logEntries(cloud));
  expect(await broken(hub)).toEqual([]);
  expect(await broken(cloud)).toEqual([]);
}

/** Power fails just before the hub's database would commit for the nth time, counting from 0. */
function powerFailing(database: Database, nth: number): Database {
  let left = nth;
  return {
    ...database,
    withTenant: (clinic, work) =>
      database.withTenant(clinic, async (tx) => {
        const result = await work(tx);
        if (left-- === 0) throw new Error('power cut');
        return result;
      }),
  };
}

/** The line drops at the nth call: before the cloud hears it, or before its answer is back. */
function lineFailing(nth: number, when: 'before' | 'after'): CloudLink {
  let left = nth;
  const cut = async <T>(call: () => Promise<T>) => {
    if (left-- !== 0) return call();
    if (when === 'after') await call();
    throw new Error('line cut');
  };
  return {
    pull: (after) => cut(() => link.pull(after)),
    push: (changes, more) => cut(() => link.push(changes, more)),
    pullLog: (after) => cut(() => link.pullLog(after)),
    pushLog: (entries) => cut(() => link.pushLog(entries)),
  };
}

/** Fails a little later each time, until a round gets through. Returns how often it failed. */
async function untilThrough(round: (nth: number) => Promise<unknown>) {
  for (let nth = 0; nth < 60; nth++) {
    try {
      await round(nth);
      return nth;
    } catch (error) {
      expect(String(error)).toMatch(/power cut|line cut/);
    }
  }
  throw new Error('Never got through');
}

/** More records than one page holds, made without the cost of a command for each. */
const bulk = (at: TestDatabase, side: string, count: number) =>
  at.asOwner(
    `insert into patients (clinic_id, full_name, phone, sex)
     select $1, $2 || ' ' || n, '+915550009000', 'other' from generate_series(1, $3::int) n`,
    [clinicId, side, count],
  );

const merge = (at: TestDatabase, keepId: string, duplicateId: string) =>
  execute(at.database, mergePatients, { actor: owner, input: { keepId, duplicateId } });

const mergedInto = async (at: TestDatabase, id: string) =>
  (
    await at.asOwner<{ into: string | null }>(
      'select merged_into_id as into from patients where id = $1',
      [id],
    )
  )[0]?.into;

/** Days of work on one side: more records, changes and log entries than one page of each. */
async function busyWeek(at: TestDatabase, side: string, shared: string) {
  await bulk(at, `${side} early`, 130);
  for (let day = 1; day <= 7; day++) {
    for (let visit = 1; visit <= 16; visit++) {
      await register(at, `${side} day ${day} visit ${visit}`, `+91555001${day}${visit + 10}0`);
    }
    await edit(at, shared, { fullName: `${side} on day ${day}` });
  }
}

beforeAll(async () => {
  ({ cloud, hub, link, key } = await startPair());
  await sync();
}, SLOW);

afterAll(async () => {
  await cloud.database.close();
  await hub.database.close();
});

describe('a week without the internet', () => {
  it(
    'ends with both sides the same, however often power or line fail while catching up',
    async () => {
      const shared = await register(hub, 'Seen By Both', '+915550005001');
      const one = await register(hub, 'Loop One', '+915550005002');
      const two = await register(hub, 'Loop Two', '+915550005003');
      await sync();

      // Merged each way apart, then buried under enough work that the two land pages apart.
      await merge(hub, one, two);
      await busyWeek(hub, 'Hub', shared);
      await busyWeek(cloud, 'Cloud', shared);
      await merge(cloud, two, one);
      const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
      for (const [at, opens] of [
        [hub, '08:00'],
        [cloud, '09:00'],
      ] as const) {
        await execute(at.database, setOpeningHours, {
          actor: owner,
          input: { branchId: branch?.id ?? '', periods: [{ day: 3, opens, closes: '13:00' }] },
        });
      }

      // Each failure leaves the hub further on, so together they cross every step of the way.
      const powerCuts = await untilThrough((nth) =>
        syncOnce(powerFailing(hub.database, nth), clinicId, link),
      );
      expect(powerCuts).toBeGreaterThan(5);
      await bulk(hub, 'Hub late', 120);
      await bulk(cloud, 'Cloud late', 120);
      for (const when of ['before', 'after'] as const) {
        await edit(hub, shared, { preferredLanguage: when === 'before' ? 'hi' : 'mr' });
        await untilThrough((nth) => syncOnce(hub.database, clinicId, lineFailing(nth, when)));
      }
      await expectSame();

      expect(await nameOf(hub, shared)).toBe('Cloud on day 7');
      // The later merge stands.
      expect(await mergedInto(hub, one)).toBe(two);
      expect(await mergedInto(hub, two)).toBeNull();
      const [counts] = await hub.asOwner<{ patients: number; registrations: number }>(
        `select (select count(*)::int from patients
                 where full_name like 'Hub %' or full_name like 'Cloud %') as patients,
           (select count(*)::int from audit_log where action = 'patient.register') as registrations`,
      );
      // Nothing twice: 2 × (130 + 112 + 120), less the shared record now named for a side.
      expect(counts?.patients).toBe(2 * (130 + 112 + 120) + 1);
      expect(counts?.registrations).toBe(3 + 2 * 112);
    },
    SLOW,
  );

  it('still honours the key of an entry a device kept all week', async () => {
    const request = {
      actor: owner,
      idempotencyKey: newId(),
      input: newPatient('Kept All Week', '+915550005004'),
    };
    const first = await execute(hub.database, registerPatient, request);
    await hub.asOwner(
      `update idempotency_keys set created_at = now() - interval '8 days' where key = $1`,
      [request.idempotencyKey],
    );
    expect(await execute(hub.database, registerPatient, request)).toEqual(first);
    await expectSame();
  });
});

describe('the same thing delivered again', () => {
  it(
    'changes nothing, however old or late it is',
    async () => {
      const sent: { changes: Parameters<CloudLink['push']>[0]; entries: string[] } = {
        changes: [],
        entries: [],
      };
      const received: Awaited<ReturnType<CloudLink['pull']>>['changes'] = [];
      const recording: CloudLink = {
        pull: async (after) => {
          const page = await link.pull(after);
          received.push(...page.changes);
          return page;
        },
        push: (changes, more) => {
          sent.changes.push(...changes);
          return link.push(changes, more);
        },
        pullLog: (after) => link.pullLog(after),
        pushLog: (entries) => {
          sent.entries.push(...entries);
          return link.pushLog(entries);
        },
      };
      const atHub = await register(hub, 'First Hub', '+915550005005');
      const atCloud = await register(cloud, 'First Cloud', '+915550005006');
      await syncOnce(hub.database, clinicId, recording);
      await edit(hub, atHub, { fullName: 'Second Hub' });
      await edit(cloud, atCloud, { fullName: 'Second Cloud' });
      await expectSame();
      const before = await contents(hub);
      const logged = await logEntries(hub);

      await link.push(sent.changes, false);
      await link.pushLog(sent.entries);
      await hub.database.withTenant(clinicId, (tx) => applyChanges(tx, clinicId, received));
      // Two rounds at once, as after a process is started twice.
      await Promise.all([sync(), sync()]);

      expect(await contents(hub)).toEqual(before);
      expect(await logEntries(hub)).toEqual(logged);
      await expectSame();
      expect(sent.changes.length).toBeGreaterThan(0);
      expect(received.length).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    'does not let a late, older copy replace a newer change that is waiting',
    async () => {
      const person = {
        fullName: 'Hired Twice',
        phone: '+915550005100',
        roles: ['receptionist' as const],
        branches: 'all' as const,
      };
      await execute(hub.database, addStaff, { actor: owner, input: person });
      await execute(cloud.database, addStaff, { actor: owner, input: person });
      await sync();
      const heldAt = async () =>
        (await hub.asOwner<{ at: string }>(`select change ->> 'changedAt' as at from sync_held`))[0]
          ?.at;
      const [held] = await hub.asOwner<{ change: Parameters<CloudLink['push']>[0][number] }>(
        'select change from sync_held',
      );
      if (!held) throw new Error('Nothing is held');
      const newest = await heldAt();
      await hub.database.withTenant(clinicId, (tx) =>
        applyChanges(tx, clinicId, [{ ...held.change, changedAt: '2020-01-01T00:00:00+00:00' }]),
      );
      expect(await heldAt()).toBe(newest);

      // Put right, so that the tests after this one start level.
      await hub.asOwner(`update users set phone = '+915550005109' where phone = '+915550005100'`);
      await hub.asOwner(
        `update memberships set full_name = 'Hired Once' where user_id in
           (select id from users where phone = '+915550005109')`,
      );
      await expectSame();
    },
    SLOW,
  );
});

/** What a record looks like if it was written while the hub's clock was a year ahead. */
async function stampedAYearAhead(at: TestDatabase, patientId: string) {
  const year = 365 * 86_400;
  // As sync does, so that the triggers leave the times as given.
  await at.asOwner(`select set_config('app.sync_applying', 'on', false)`);
  await at.asOwner(
    `update patients set field_times = (
       select jsonb_object_agg(key, value::bigint + $2::bigint * 1000000)
       from jsonb_each_text(field_times))
     where id = $1`,
    [patientId, year],
  );
  await at.asOwner(
    `update sync_changes set changed_at = changed_at + make_interval(secs => $2)
     where table_name = 'patients' and row_key ->> 'id' = $1`,
    [patientId, year],
  );
  await at.asOwner(`select set_config('app.sync_applying', 'off', false)`);
}

describe('a hub with a wrong clock', () => {
  it(
    'may win a change made apart from it, but never one made over its own',
    async () => {
      const id = await register(hub, 'Clock Trouble', '+915550005007');
      await sync();
      await edit(hub, id, { fullName: 'From A Fast Hub' });
      await stampedAYearAhead(hub, id);
      await edit(cloud, id, { fullName: 'Later In Truth' });
      await expectSame();
      expect(await nameOf(cloud, id)).toBe('From A Fast Hub');
      // The value that lost is not gone: the log has both.
      expect((await logEntries(cloud)).join()).toContain('Later In Truth');

      // Seen and corrected in the cloud: that is later, whatever the stamps say.
      await edit(cloud, id, { fullName: 'Put Right' });
      await expectSame();
      expect(await nameOf(hub, id)).toBe('Put Right');
      // And again at the hub, once its clock has been set.
      await edit(hub, id, { fullName: 'Put Right Again' });
      await expectSame();
      expect(await nameOf(cloud, id)).toBe('Put Right Again');
    },
    SLOW,
  );

  it('is measured at each round, so that the owner can be told', async () => {
    const ahead = async () =>
      Number(
        (await hub.asOwner<{ ms: string }>('select clock_ahead_ms as ms from sync_state'))[0]?.ms,
      );
    const hours = 3 * 3_600_000;
    await syncOnce(hub.database, clinicId, link, () => Date.now() + hours);
    expect(Math.abs((await ahead()) - hours)).toBeLessThan(5000);
    await syncOnce(hub.database, clinicId, link, () => Date.now() - hours);
    expect(Math.abs((await ahead()) + hours)).toBeLessThan(5000);
    await sync();
    expect(Math.abs(await ahead())).toBeLessThan(5000);
  });
});

describe('a cloud put back from a backup', () => {
  /** Replaces the cloud with the dumped one, as restoring it would. */
  async function restoreCloud(backup: Blob, { newServerId }: { newServerId: boolean }) {
    await cloud.database.close();
    cloud = await createTestDatabase(backup);
    if (newServerId) {
      await cloud.asOwner(
        `create or replace function app.server_id() returns uuid language sql stable
         as $$ select '${newId()}'::uuid $$`,
      );
    }
    link = connectTo(cloudApp(cloud), key);
  }

  /** Work on both sides that reaches both, and that the backup does not have. */
  async function workAfterTheBackup(label: string, phone: string) {
    const atCloud = await register(cloud, `${label} Made In Cloud`, `${phone}1`);
    const atHub = await register(hub, `${label} Made At Hub`, `${phone}2`);
    await expectSame();
    return { atCloud, atHub };
  }

  it(
    'is given back by the hub everything it lost, the cloud’s own included',
    async () => {
      const backup = await cloud.dump();
      const { atCloud, atHub } = await workAfterTheBackup('Lost', '+91555000601');
      await restoreCloud(backup, { newServerId: true });
      expect(await nameOf(cloud, atCloud)).toBeUndefined();
      // Busier since than it had been, so its numbers alone would not give it away.
      await bulk(cloud, 'Since restore', 20);

      await expectSame();
      expect(await nameOf(cloud, atCloud)).toBe('Lost Made In Cloud');
      expect(await nameOf(cloud, atHub)).toBe('Lost Made At Hub');
      const [state] = await hub.asOwner('select resend from sync_state');
      expect(state).toEqual({ resend: false });
    },
    SLOW,
  );

  it(
    'catches up even if the resend is cut off part way',
    async () => {
      const backup = await cloud.dump();
      const { atCloud } = await workAfterTheBackup('Cut', '+91555000603');
      await restoreCloud(backup, { newServerId: true });
      await untilThrough((nth) => syncOnce(powerFailing(hub.database, nth), clinicId, link));
      await expectSame();
      expect(await nameOf(cloud, atCloud)).toBe('Cut Made In Cloud');
    },
    SLOW,
  );

  it(
    'is noticed by how far its log goes, if nobody gave it a new server ID',
    async () => {
      const backup = await cloud.dump();
      const { atCloud } = await workAfterTheBackup('Again', '+91555000602');
      await restoreCloud(backup, { newServerId: false });

      await sync();
      expect((await sync()).held).toBe(0);
      expect(await nameOf(cloud, atCloud)).toBe('Again Made In Cloud');
      expect(await contents(hub)).toEqual(await contents(cloud));
      // The cloud will not take back entries in what is still its own chain: they stay here only.
      const inCloud = (await logEntries(cloud)).join();
      expect((await logEntries(hub)).join()).toContain('Again Made In Cloud');
      expect(inCloud).not.toContain('Again Made In Cloud');
      expect(inCloud).toContain('Again Made At Hub');
    },
    SLOW,
  );
});
