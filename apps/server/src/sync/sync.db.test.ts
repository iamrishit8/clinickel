/** A hub and a cloud, each with its own database, speaking over the cloud's real routes. */
import { createSmsSimulator } from '@clinickel/adapters';
import { newId, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, SCHEMA_VERSION, seedDemoClinic, SYNCED_TABLE_NAMES } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { createAuth } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { recordConsent } from '../consent/commands.ts';
import { addStaff, updateStaff } from '../identity/commands.ts';
import { setOpeningHours } from '../identity/setup.ts';
import { createLogger } from '../logger.ts';
import { registerPatient, updatePatient } from '../patients/commands.ts';
import { execute } from '../pipeline/command.ts';
import { httpCloudLink } from './client.ts';
import { syncOnce, type CloudLink } from './exchange.ts';
import { addHub, revokeHub } from './hubs.ts';
import { newHubKey } from './key.ts';

const SLOW = 180_000;
const clinicId = DEMO_CLINIC_ID;
const owner: Actor = { kind: 'staff', clinicId, staffId: newId(), roles: ['owner', 'doctor'] };

let cloud: TestDatabase;
let hub: TestDatabase;
let app: ReturnType<typeof createApp>;
let link: CloudLink;
let key: string;
let hubId: string;

const connect = (hubKey: string) =>
  httpCloudLink({
    url: 'https://cloud.example',
    key: hubKey,
    send: (url, init) => app.request(url, init),
  });

async function register(at: TestDatabase, fullName: string, phone: string) {
  const input = {
    fullName,
    phone,
    sex: 'female',
    dateOfBirth: '1984-03-12',
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
    notDuplicates: [],
  };
  return (await execute(at.database, registerPatient, { actor: owner, input })).patientId;
}

const rename = (at: TestDatabase, patientId: string, fullName: string) =>
  execute(at.database, updatePatient, {
    actor: owner,
    input: {
      patientId,
      fullName,
      phone: '+915550003000',
      sex: 'female',
      dateOfBirth: '1984-03-12',
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    },
  });

const nameOf = async (at: TestDatabase, patientId: string) =>
  (
    await at.asOwner<{ full_name: string }>('select full_name from patients where id = $1', [
      patientId,
    ])
  )[0]?.full_name;

/** Every synced record, with a membership's number in place of its server's own user ID. */
async function contents(at: TestDatabase) {
  const all: Record<string, unknown[]> = {};
  for (const table of SYNCED_TABLE_NAMES) {
    const data =
      table === 'memberships'
        ? `(to_jsonb(t) - 'user_id') || jsonb_build_object('phone', u.phone)`
        : 'to_jsonb(t)';
    const join = table === 'memberships' ? 'join users u on u.id = t.user_id' : '';
    const found = await at.asOwner<{ data: unknown }>(
      `select ${data} as data from ${table} t ${join} order by 1`,
    );
    all[table] = found.map((row) => row.data);
  }
  return all;
}

const sync = () => syncOnce(hub.database, clinicId, link);
async function expectSame() {
  expect(await contents(hub)).toEqual(await contents(cloud));
}

beforeAll(async () => {
  cloud = await createTestDatabase();
  hub = await createTestDatabase();
  await seedDemoClinic(cloud.database);
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: cloud.database, sms: createSmsSimulator(), logger });
  const config = loadConfig({
    CLINICKEL_MODE: 'cloud',
    CLINICKEL_DATABASE_URL: 'postgres://unused/unused',
  });
  app = createApp({ config, logger, api: { database: cloud.database, auth } });

  const made = newHubKey(clinicId);
  key = made.key;
  hubId = (
    await execute(cloud.database, addHub, {
      actor: owner,
      input: { name: 'Reception', keyHash: made.keyHash },
    })
  ).hubId;
  link = connect(key);
}, SLOW);

afterAll(async () => {
  await cloud.database.close();
  await hub.database.close();
});

describe('sync between a hub and the cloud', () => {
  it(
    'fills an empty hub, carrying on from where the line was cut',
    async () => {
      let pulls = 0;
      // More than one page of records, and the clinic they all refer to changed after them.
      await cloud.asOwner(
        `insert into patients (clinic_id, full_name, phone, sex)
         select $1, 'Bulk ' || n, '+915550009000', 'other' from generate_series(1, 250) n`,
        [clinicId],
      );
      await cloud.asOwner(`update clinics set name = 'Renamed Last' where id = $1`, [clinicId]);
      const failing: CloudLink = {
        pull: async (after) => {
          if (pulls++ > 0) throw new Error('line cut');
          return link.pull(after);
        },
        push: (changes, more) => link.push(changes, more),
      };
      await expect(syncOnce(hub.database, clinicId, failing)).rejects.toThrow('line cut');
      const [state] = await hub.asOwner<{ pulled_seq: string }>(
        'select pulled_seq from sync_state',
      );
      expect(Number(state?.pulled_seq)).toBeGreaterThan(0);

      const result = await sync();
      expect(result).toMatchObject({ sent: 0, held: 0 });
      await expectSame();
      expect((await contents(hub))['patients']?.length).toBeGreaterThan(250);
    },
    SLOW,
  );

  it('has nothing to do a second time', async () => {
    expect(await sync()).toEqual({ received: 0, sent: 0, held: 0 });
  });

  it(
    'carries changes both ways, including removals and ledgers',
    async () => {
      const atHub = await register(hub, 'Made At Hub', '+915550003001');
      const atCloud = await register(cloud, 'Made At Cloud', '+915550003002');
      await execute(hub.database, recordConsent, {
        actor: owner,
        input: {
          patientId: atHub,
          purpose: 'care',
          language: 'en',
          method: 'verbal',
          guardian: null,
          noticeLanguage: 'en',
          noticeVersion: 1,
        },
      });
      // Edited after the consent was recorded, so the consent is read before its patient.
      await rename(hub, atHub, 'Renamed At Hub');
      const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
      const hours = (periods: { day: number; opens: string; closes: string }[]) =>
        execute(hub.database, setOpeningHours, {
          actor: owner,
          input: { branchId: branch?.id ?? '', periods },
        });
      await hours([{ day: 1, opens: '08:00', closes: '12:00' }]);

      expect((await sync()).held).toBe(0);
      expect(await nameOf(cloud, atHub)).toBe('Renamed At Hub');
      expect(await nameOf(hub, atCloud)).toBe('Made At Cloud');
      await expectSame();

      await hours([{ day: 2, opens: '10:00', closes: '14:00' }]);
      expect((await sync()).held).toBe(0);
      await expectSame();
    },
    SLOW,
  );

  it(
    'keeps the later of two changes to one record, on both sides',
    async () => {
      const first = await register(hub, 'Twice Changed', '+915550003003');
      const second = await register(hub, 'Also Changed', '+915550003004');
      await sync();
      await rename(hub, first, 'Hub Earlier');
      await rename(cloud, first, 'Cloud Later');
      await rename(cloud, second, 'Cloud Earlier');
      await rename(hub, second, 'Hub Later');
      await sync();
      for (const at of [hub, cloud]) {
        expect(await nameOf(at, first)).toBe('Cloud Later');
        expect(await nameOf(at, second)).toBe('Hub Later');
      }
      await expectSame();
    },
    SLOW,
  );

  it('treats a page delivered twice, or whose answer was lost, as once', async () => {
    const id = await register(hub, 'Sent Twice', '+915550003005');
    let lost = true;
    const forgetful: CloudLink = {
      pull: (after) => link.pull(after),
      push: async (changes, more) => {
        const answer = await link.push(changes, more);
        if (lost) {
          lost = false;
          throw new Error('answer lost');
        }
        return answer;
      },
    };
    await expect(syncOnce(hub.database, clinicId, forgetful)).rejects.toThrow('answer lost');
    await rename(cloud, id, 'Changed Since');
    await sync();
    expect(await nameOf(cloud, id)).toBe('Changed Since');
    await expectSame();
  });

  it(
    'sets aside a change that cannot be applied, and carries the rest',
    async () => {
      const person = {
        fullName: 'Hired Twice',
        phone: '+915550003100',
        roles: ['receptionist' as const],
        branches: 'all' as const,
      };
      await execute(hub.database, addStaff, { actor: owner, input: person });
      await execute(cloud.database, addStaff, { actor: owner, input: person });
      const id = await register(hub, 'Still Arrives', '+915550003006');

      // One on each side, and both reported.
      expect((await sync()).held).toBe(2);
      expect(await nameOf(cloud, id)).toBe('Still Arrives');
      expect((await sync()).held).toBe(2);
    },
    SLOW,
  );

  it('ends the sessions of a person switched off on the other side', async () => {
    const person = {
      fullName: 'Leaving Soon',
      phone: '+915550003101',
      roles: ['receptionist' as const],
      branches: 'all' as const,
    };
    const { staffId } = await execute(cloud.database, addStaff, { actor: owner, input: person });
    await sync();
    const deviceId = newId();
    await hub.asOwner(
      `insert into devices (id, clinic_id, secret_hash, name, last_seen_at)
       values ($1, $2, 'x', 'Desk', now())`,
      [deviceId, clinicId],
    );
    await hub.asOwner(
      `insert into sessions
         (clinic_id, membership_id, device_id, token_hash, method, started_at, last_used_at)
       values ($1, $2, $3, 'x', 'otp', now(), now())`,
      [clinicId, staffId, deviceId],
    );
    await execute(cloud.database, updateStaff, {
      actor: owner,
      input: { ...person, staffId, active: false },
    });
    await sync();
    const [session] = await hub.asOwner<{ ended: boolean }>(
      'select ended_at is not null as ended from sessions where membership_id = $1',
      [staffId],
    );
    expect(session?.ended).toBe(true);
  });
});

describe('what the cloud refuses', () => {
  const post = (path: string, body: object, hubKey = key) =>
    app.request(path, {
      method: 'POST',
      headers: { authorization: `Bearer ${hubKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const pull = { schema: SCHEMA_VERSION, after: 0 };

  it('a request without a registered key', async () => {
    expect((await post('/api/sync/pull', pull, '')).status).toBe(401);
    expect((await post('/api/sync/pull', pull, newHubKey(clinicId).key)).status).toBe(401);
    // The right secret under another clinic's ID finds nothing.
    const moved = `${newId()}.${key.split('.')[1]}`;
    expect((await post('/api/sync/pull', pull, moved)).status).toBe(401);
  });

  it('a hub on another version', async () => {
    const response = await post('/api/sync/pull', { ...pull, schema: SCHEMA_VERSION - 1 });
    expect(response.status).toBe(409);
  });

  it('records for another clinic, unknown kinds and removals of patients', async () => {
    const [patient] = await cloud.asOwner<{ data: Record<string, unknown> }>(
      'select to_jsonb(p) as data from patients p limit 1',
    );
    const change = {
      table: 'patients',
      key: { id: newId() },
      deleted: false,
      changedAt: '2030-01-01T00:00:00+00:00',
      data: { ...patient?.data, id: newId(), clinic_id: newId() },
    };
    const push = (one: object) =>
      post('/api/sync/push', { schema: SCHEMA_VERSION, changes: [one], more: false });
    const before = await contents(cloud);
    expect((await push(change)).status).toBe(500);
    expect((await push({ ...change, table: 'sessions' })).status).toBe(422);
    const removal = { ...change, key: { id: patient?.data['id'] }, deleted: true, data: null };
    expect((await push(removal)).status).toBe(500);
    expect(await contents(cloud)).toEqual(before);
  });

  it('a hub whose key the owner has revoked', async () => {
    await execute(cloud.database, revokeHub, { actor: owner, input: { hubId } });
    await expect(sync()).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});
