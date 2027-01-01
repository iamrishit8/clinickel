import type { Board } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, insertSyncHub, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { createApp } from '../app.ts';
import { sha256 } from '../auth/secrets.ts';
import { createAuth } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import { checkIn, moveToken, prioritise } from './commands.ts';
import { addScreen, readScreens, removeScreen } from './screens.ts';

let test: TestDatabase;
let app: ReturnType<typeof createApp>;
let branchId = '';
let doctorId = '';

// A Monday morning in India; the demo doctors sit Monday to Saturday.
const NOW = new Date('2027-01-04T08:00:00+05:30');
const today = '2027-01-04';
const SECRET = 'screen-secret-screen-secret-screen-secret';

const actor = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  input: unknown,
  as: Actor = actor('receptionist'),
) => execute(test.database, command, { actor: as, input, idempotencyKey: newId() });

const read = <Schema extends z.ZodType, Result>(
  definition: Query<Schema, Result>,
  input: unknown,
  as: Actor = actor('receptionist'),
) => query(test.database, definition, { actor: as, input, requestId: newId() });

const add = async (more: object = {}) =>
  (await run(addScreen, {
    branchId,
    languages: 'hi-en',
    showNames: true,
    secretHash: sha256(SECRET),
    ...more,
  })) as { screenId: string; clinicId: string };

const ask = (body: object) =>
  app.request('/api/tv/board', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const board = async (screenId: string): Promise<Board> => {
  const response = await ask({ clinicId: DEMO_CLINIC_ID, screenId, secret: SECRET });
  expect(response.status).toBe(200);
  return (await response.json()) as Board;
};

let people = 0;
const arrive = async (fullName: string) => {
  people += 1;
  const { patientId } = (await run(registerPatient, {
    fullName,
    phone: `+91555000${String(6000 + people)}`,
    sex: 'female',
    dateOfBirth: null,
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
    notDuplicates: [],
  })) as { patientId: string };
  const input = { patientId, branchId, staffId: doctorId, date: today };
  return ((await run(checkIn, input)) as { entryId: string }).entryId;
};

const move = (entryId: string, from: string, to: string) => run(moveToken, { entryId, from, to });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  await test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
    const result = (await tx.execute(sql`
      select branch_id, membership_id from doctor_schedules order by membership_id limit 1
    `)) as unknown as { rows: { branch_id: string; membership_id: string }[] };
    branchId = result.rows[0]?.branch_id ?? '';
    doctorId = result.rows[0]?.membership_id ?? '';
  });
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: test.database, sms: { send: async () => {} }, logger });
  const config = loadConfig({ CLINICKEL_MODE: 'hub' });
  app = createApp({ config, logger, api: { database: test.database, auth } });
}, 60_000);
afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('a waiting-room screen', () => {
  let screenId = '';
  const entries: string[] = [];

  beforeAll(async () => {
    screenId = (await add()).screenId;
    for (const name of [
      'Asha Patil',
      'Meena Kulkarni',
      'Sunita Rao',
      'Farida Shaikh',
      'Lata Joshi',
      'Baby of Rekha Jain',
      'Nita Shah',
      'Gita Nair',
    ]) {
      entries.push(await arrive(name));
    }
    await move(entries[0] ?? '', 'waiting', 'consulting');
    await move(entries[1] ?? '', 'waiting', 'vitals');
    await run(prioritise, {
      entryId: entries[4],
      from: 'none',
      to: 'emergency',
      reason: 'Chest pain',
    });
  });

  it('shows tokens by the order of calling, with short names and no more', async () => {
    const shown = await board(screenId);
    const [doctor] = shown.doctors;
    expect(doctor?.withDoctor).toEqual([{ number: 1, name: 'Asha P.' }]);
    expect(doctor?.atVitals).toEqual([{ number: 2, name: 'Meena K.' }]);
    expect(doctor?.next.map((one) => [one.number, one.name])).toEqual([
      [5, 'Lata J.'],
      [3, 'Sunita R.'],
      [4, 'Farida S.'],
      [6, null],
    ]);
    expect(doctor?.more).toBe(2);
    const text = JSON.stringify(shown);
    for (const hidden of ['Patil', 'Rekha', '+91555', 'Chest pain', 'emergency', 'patient']) {
      expect(text).not.toContain(hidden);
    }
  });

  it('calls each token sent to the doctor or to vitals, once per call', async () => {
    const first = await board(screenId);
    expect(first.calls.map((call) => [call.number, call.to])).toEqual([
      [1, 'doctor'],
      [2, 'vitals'],
    ]);
    expect((await board(screenId)).calls).toEqual(first.calls);
    // Sent back and called again later is a new call.
    await move(entries[0] ?? '', 'consulting', 'ready');
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await move(entries[0] ?? '', 'ready', 'consulting');
    const again = (await board(screenId)).calls.find((call) => call.number === 1);
    expect(again?.id).not.toBe(first.calls[0]?.id);
    vi.setSystemTime(NOW);
  });

  it('shows numbers only where names were turned off', async () => {
    const bare = (await add({ showNames: false })).screenId;
    const text = JSON.stringify(await board(bare));
    expect(text).not.toContain('Asha');
    expect((await board(bare)).doctors[0]?.withDoctor).toEqual([{ number: 1, name: null }]);
  });

  it('needs its own secret, and belongs to one clinic', async () => {
    const good = { clinicId: DEMO_CLINIC_ID, screenId, secret: SECRET };
    for (const body of [
      { ...good, secret: 'x'.repeat(43) },
      { ...good, clinicId: newId() },
      { ...good, screenId: newId() },
    ]) {
      expect((await ask(body)).status).toBe(404);
    }
    const elsewhere = await test.database.withTenant(newId(), (tx) =>
      tx.execute(sql`select 1 from waiting_screens`),
    );
    expect((elsewhere as unknown as { rows: unknown[] }).rows).toEqual([]);
  });

  it('stops when turned off, and both steps are in the log without the secret', async () => {
    const { screenId: id } = await add();
    await run(removeScreen, { screenId: id });
    expect((await ask({ clinicId: DEMO_CLINIC_ID, screenId: id, secret: SECRET })).status).toBe(
      404,
    );
    const listed = await read(readScreens, { branchId });
    expect(listed.map((one) => one.id)).not.toContain(id);
    const logged = await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      tx.execute(
        sql`select action, after_data::text as after from audit_log where entity_id = ${id}`,
      ),
    );
    const rows = (logged as unknown as { rows: { action: string; after: string }[] }).rows;
    expect(rows.map((row) => row.action).sort()).toEqual(['screen.add', 'screen.remove']);
    expect(JSON.stringify(rows)).not.toContain(sha256(SECRET));
  });

  it('is not served from a copy that only follows a hub', async () => {
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      insertSyncHub(tx, { clinicId: DEMO_CLINIC_ID, name: 'Hub', keyHash: 'c'.repeat(64) }),
    );
    expect((await ask({ clinicId: DEMO_CLINIC_ID, screenId, secret: SECRET })).status).toBe(403);
    await expect(add()).rejects.toMatchObject({ code: 'forbidden' });
  });
});
