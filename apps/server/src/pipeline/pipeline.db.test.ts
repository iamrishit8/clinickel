import { AppError, idFrom, newId, type Actor, type Permission } from '@clinickel/core';
import { DEMO_CLINIC_ID, findBrokenAuditEntries, patients, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createLogger } from '../logger.ts';
import { defineCommand, defineQuery, execute, query } from './command.ts';
import { workOutbox } from './outbox.ts';

const permission: Permission = { action: 'patient.register', roles: ['receptionist'] };
const actor: Actor = {
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: idFrom(0, new Uint8Array(16)),
  roles: ['receptionist'],
};
const otherClinic: Actor = { ...actor, clinicId: '019b76da-a800-7000-8000-000000000002' };

const register = defineCommand({
  permission,
  input: z.object({ fullName: z.string().min(1), fail: z.boolean().default(false) }),
  async run({ tx, actor, input }) {
    const id = newId();
    await tx.insert(patients).values({
      id,
      clinicId: actor.clinicId,
      fullName: input.fullName,
      phone: '+915550009999',
      sex: 'female',
    });
    if (input.fail) throw new AppError('conflict', 'The rule refused.');
    return {
      result: { id },
      audit: [{ entityType: 'patient', entityId: id, after: { fullName: input.fullName } }],
      events: [{ type: 'patient.registered', payload: { patientId: id } }],
    };
  },
});

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 60_000);
afterAll(() => test.database.close());

/** How many rows each table that a write touches has. */
async function counts() {
  const [row] = await test.asOwner<Record<string, number>>(`
    select (select count(*)::int from patients) as patients,
           (select count(*)::int from audit_log) as audit,
           (select count(*)::int from outbox_events) as events,
           (select count(*)::int from pgboss.job where name = 'outbox') as jobs,
           (select count(*)::int from idempotency_keys) as keys
  `);
  return row;
}

const unchanged = async (work: () => Promise<unknown>, error: object) => {
  const before = await counts();
  await expect(work()).rejects.toMatchObject(error);
  expect(await counts()).toEqual(before);
};

const added = (before: Record<string, number> | undefined, by: number) =>
  Object.fromEntries(Object.entries(before ?? {}).map(([name, count]) => [name, count + by]));

describe('commands', () => {
  it('saves the change, audit entry, event, job and key together', async () => {
    const before = await counts();
    const { id } = await execute(test.database, register, {
      actor,
      input: { fullName: 'Asha Test' },
      requestId: 'request-1',
      idempotencyKey: newId(),
    });
    expect(await counts()).toEqual(added(before, 1));
    const [entry] = await test.asOwner('select * from audit_log order by seq desc limit 1');
    expect(entry).toMatchObject({
      action: 'patient.register',
      actor_id: actor.staffId,
      entity_id: id,
      after_data: { fullName: 'Asha Test' },
      request_id: 'request-1',
    });
  });

  it('saves nothing when the rule fails', () =>
    unchanged(
      () =>
        execute(test.database, register, {
          actor,
          input: { fullName: 'Asha Test', fail: true },
          idempotencyKey: newId(),
        }),
      { code: 'conflict' },
    ));

  it('refuses a role without permission, before reading the input', () =>
    unchanged(
      () =>
        execute(test.database, register, {
          actor: { ...actor, roles: ['pharmacist'] },
          input: {},
        }),
      { code: 'forbidden' },
    ));

  it('refuses invalid input', () =>
    unchanged(() => execute(test.database, register, { actor, input: {} }), {
      code: 'validation_failed',
    }));

  it('answers a repeated request without doing it again', async () => {
    const request = { actor, input: { fullName: 'Once Only' }, idempotencyKey: newId() };
    const first = await execute(test.database, register, request);
    const before = await counts();
    expect(await execute(test.database, register, request)).toEqual(first);
    expect(await counts()).toEqual(before);
  });

  it('replays text that looks like a number or JSON unchanged', async () => {
    for (const text of ['14', 'true', 'null', '{"a":1}']) {
      const echo = defineCommand({
        permission,
        input: z.undefined(),
        run: async () => ({
          result: text,
          audit: [{ entityType: 'test', entityId: newId() }],
        }),
      });
      const request = { actor, input: undefined, idempotencyKey: newId() };
      expect(await execute(test.database, echo, request)).toBe(text);
      expect(await execute(test.database, echo, request)).toBe(text);
    }
  });

  it('refuses a key reused for a different request or by someone else', async () => {
    const idempotencyKey = newId();
    const request = { actor, input: { fullName: 'First' }, idempotencyKey };
    await execute(test.database, register, request);
    for (const changed of [
      { ...request, input: { fullName: 'Second' } },
      { ...request, actor: { ...actor, staffId: newId() } },
    ]) {
      await unchanged(() => execute(test.database, register, changed), { code: 'conflict' });
    }
    // Keys belong to a clinic, so another one can use the same value.
    await test.asOwner(`insert into clinics (id, name) values ($1, 'Other')`, [
      otherClinic.clinicId,
    ]);
    await execute(test.database, register, { ...request, actor: otherClinic });
  });
});

describe('queries', () => {
  const view = defineQuery({
    permission: { action: 'patient.view', roles: ['receptionist'] },
    input: z.object({ id: z.uuid() }),
    async run({ input }) {
      return { result: 'record', viewed: [{ entityType: 'patient', entityId: input.id }] };
    },
  });

  it('records who saw a record', async () => {
    const id = newId();
    expect(await query(test.database, view, { actor, input: { id } })).toBe('record');
    const entries = await test.asOwner('select action from audit_log where entity_id = $1', [id]);
    expect(entries).toEqual([{ action: 'patient.view' }]);
  });

  it('refuses a role without permission', () =>
    unchanged(
      () => query(test.database, view, { actor: { ...actor, roles: ['lab'] }, input: {} }),
      {
        code: 'forbidden',
      },
    ));
});

describe('audit log', () => {
  const broken = () => test.database.withTenant(DEMO_CLINIC_ID, findBrokenAuditEntries);
  const denied = (statement: string) =>
    expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement)),
    ).rejects.toMatchObject({ cause: { code: '42501' } });

  it('cannot be changed or emptied by the application', async () => {
    await denied(`update audit_log set action = 'x'`);
    await denied('delete from audit_log');
    await denied('truncate audit_log');
  });

  it('numbers each clinic from one and notices tampering', async () => {
    const [first] = await test.asOwner(
      'select min(seq)::int as seq from audit_log where clinic_id = $1',
      [otherClinic.clinicId],
    );
    expect(first).toEqual({ seq: 1 });
    expect(await broken()).toEqual([]);

    await test.asOwner(`update audit_log set action = 'x' where clinic_id = $1 and seq = 1`, [
      DEMO_CLINIC_ID,
    ]);
    expect(await broken()).toEqual([1]);

    await test.asOwner('delete from audit_log where clinic_id = $1 and seq = 2', [DEMO_CLINIC_ID]);
    expect(await broken()).toEqual([1, 3]);
  });
});

describe('outbox', () => {
  it('delivers each event once, retrying a failed handler', async () => {
    const seen: string[] = [];
    const lines: string[] = [];
    let failures = 1;
    // Retry at once rather than after the queue's backoff.
    await test.asOwner(`update pgboss.job set retry_delay = 0, retry_backoff = false`);
    await workOutbox(
      test.database,
      {
        'patient.registered': [
          async (_tx, event) => {
            if (failures-- > 0) throw new Error('Asha Test could not be messaged');
            seen.push(event.id);
          },
        ],
      },
      createLogger('warn', (line) => lines.push(line)),
    );
    const pending = async () => {
      const [row] = await test.asOwner<{ events: number; jobs: number }>(`
        select (select count(*)::int from outbox_events where processed_at is null) as events,
               (select count(*)::int from pgboss.job
                where name = 'outbox' and state <> 'completed') as jobs
      `);
      return row;
    };
    await expect.poll(pending, { timeout: 30_000, interval: 500 }).toEqual({ events: 0, jobs: 0 });

    const [total] = await test.asOwner<{ count: number }>(
      'select count(*)::int as count from outbox_events',
    );
    expect(new Set(seen).size).toBe(total?.count);
    expect(seen).toHaveLength(total?.count ?? 0);
    expect(lines.join()).toContain('background job failed');
    expect(lines.join()).not.toContain('Asha');
  }, 60_000);
});
