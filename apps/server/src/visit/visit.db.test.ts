import { createSmsSimulator } from '@clinickel/adapters';
import type { PublicSite, Queue, VisitClinic, VisitSlots, VisitStatus } from '@clinickel/contracts';
import { HUB_QUIET_MS, newId, NOTICE_VERSION, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, insertSyncHub, seedDemoClinic, useSyncHubKey } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { createAuth } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { execute, query } from '../pipeline/command.ts';
import { checkIn, moveToken } from '../queue/commands.ts';
import { readQueue } from '../queue/queries.ts';

// A Monday morning in India; the demo doctors sit Monday to Saturday.
const NOW = new Date('2027-01-04T08:00:00+05:30');
const today = '2027-01-04';
const clinicId = DEMO_CLINIC_ID;
const PHONE = '+915550007001';

let test: TestDatabase;
let app: ReturnType<typeof createApp>;
const sms = createSmsSimulator();
let branchId = '';
let staffId = '';

const desk: Actor = { kind: 'staff', clinicId, staffId: newId(), roles: ['receptionist'] };

const send = async <Answer>(path: string, body: unknown, key = newId()) => {
  const response = await app.request(`/api/public/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Answer };
};

const codeSent = () => /^\d{6}/.exec(sms.sent().at(-1)?.text ?? '')?.[0] ?? '';

/** Asks for a code as a patient would, waiting out the gap between two to one number. */
async function prove(phone = PHONE) {
  vi.setSystemTime(Date.now() + 31_000);
  await send('code', { clinicId, phone });
  const { body } = await send<{ proof: string }>('verify', { clinicId, phone, code: codeSent() });
  return body.proof;
}

const booking = (proof: string, time: string, more: object = {}) => ({
  clinicId,
  phone: PHONE,
  proof,
  branchId,
  staffId,
  date: today,
  time,
  fullName: 'Zoya Fernandes',
  sex: 'female',
  age: 34,
  language: 'en',
  noticeLanguage: 'en',
  noticeVersion: NOTICE_VERSION,
  guardian: null,
  ...more,
});

const book = (input: object, key?: string) =>
  send<{ result: { appointmentId: string } }>('book', input, key);

const slotsToday = async () => {
  const { body } = await send<VisitSlots>('slots', { clinicId, branchId, staffId });
  return body.days.find((day) => day.date === today)?.times ?? [];
};

const status = async (visitId: string) =>
  (await send<VisitStatus>('status', { clinicId, visitId })).body;

const count = async (statement: ReturnType<typeof sql>) => {
  const result = await test.database.withTenant(clinicId, (tx) => tx.execute(statement));
  return Number((result as unknown as { rows: { n: string }[] }).rows[0]?.n);
};

const arrive = async (patientId: string) =>
  (await execute(test.database, checkIn, {
    actor: desk,
    input: { patientId, branchId, staffId, date: today },
    idempotencyKey: newId(),
  })) as { entryId: string; number: number };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: test.database, sms, logger });
  const config = loadConfig({
    CLINICKEL_MODE: 'cloud',
    CLINICKEL_DATABASE_URL: 'postgres://unused',
  });
  app = createApp({
    config,
    logger,
    api: { database: test.database, auth },
    publicPages: { sms },
  });
  await test.database.withTenant(clinicId, async (tx) => {
    const result = (await tx.execute(sql`
      select branch_id, membership_id from doctor_schedules
      order by membership_id`)) as unknown as {
      rows: { branch_id: string; membership_id: string }[];
    };
    branchId = result.rows[0]?.branch_id ?? '';
    staffId = result.rows[0]?.membership_id ?? '';
  });
}, 120_000);
beforeEach(() => vi.setSystemTime(Math.max(Date.now(), NOW.getTime())));
afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('the public page', () => {
  it('names the clinic and the doctors who take bookings online', async () => {
    const { body } = await send<VisitClinic>('clinic', { clinicId });
    expect(body.branches[0]?.doctors.map((doctor) => doctor.staffId)).toContain(staffId);
    expect((await slotsToday()).length).toBeGreaterThan(0);
  });

  it('shows nothing of a clinic that does not exist', async () => {
    const other = newId();
    expect((await send('clinic', { clinicId: other })).status).toBe(404);
    expect((await send('status', { clinicId: other, visitId: newId() })).status).toBe(404);
  });

  it('shows one clinic’s visit to no other', async () => {
    const proof = await prove('+915550007002');
    const made = await book(
      booking(proof, '12:50', { phone: '+915550007002', fullName: 'Someone Else' }),
    );
    const visitId = made.body.result.appointmentId;
    const elsewhere = await send('status', { clinicId: newId(), visitId });
    expect(elsewhere.status).toBe(404);
  });
});

describe('booking online', () => {
  it('needs the code sent to the number', async () => {
    const wrong = await book(booking('1.forged', '10:00'));
    expect(wrong.status).toBe(401);
    vi.setSystemTime(Date.now() + 31_000);
    await send('code', { clinicId, phone: PHONE });
    const guess = codeSent() === '000000' ? '111111' : '000000';
    const refused = await send('verify', { clinicId, phone: PHONE, code: guess });
    expect(refused.body).toEqual({ status: 'wrong_code' });
    const proved = await send<{ proof: string }>('verify', {
      clinicId,
      phone: PHONE,
      code: codeSent(),
    });
    expect(proved.body).toMatchObject({ status: 'verified' });
    // Proof of one number books nothing in another's name.
    const borrowed = booking(proved.body.proof, '10:00', { phone: '+915550007009' });
    expect((await book(borrowed)).status).toBe(401);
  });

  it('sends a code that cannot be used to sign in', async () => {
    const phone = '5550000100';
    vi.setSystemTime(Date.now() + 31_000);
    await send('code', { clinicId, phone });
    const auth = createAuth({ database: test.database, sms, logger: createLogger('error') });
    const input = { phone: `+91${phone}`, code: codeSent() };
    const { result, signedIn } = await auth.verifyCode(input, undefined, 'Test');
    expect(result.status).toBe('wrong_code');
    expect(signedIn).toBeUndefined();
  });

  it('will not send a second code at once', async () => {
    const phone = '+915550007003';
    await send('code', { clinicId, phone });
    expect((await send('code', { clinicId, phone })).body).toEqual({ status: 'wait' });
  });

  it('registers the patient with their consent, once however often it is sent', async () => {
    const input = booking(await prove(), '10:00');
    const key = newId();
    const first = await book(input, key);
    expect(first.status).toBe(200);
    expect((await book(input, key)).body).toEqual(first.body);

    const id = first.body.result.appointmentId;
    expect(await status(id)).toMatchObject({ state: 'booked', time: '10:00', token: null });
    expect(await slotsToday()).not.toContain('10:00');
    expect(
      await count(sql`select count(*) as n from patients where full_name = 'Zoya Fernandes'`),
    ).toBe(1);
    expect(await count(sql`select count(*) as n from consent_events where method = 'online'`)).toBe(
      2,
    );
    expect(
      await count(sql`select count(*) as n from audit_log
        where action = 'visit.book' and actor_kind = 'system' and entity_id = ${id}`),
    ).toBe(1);
  });

  it('uses the record already under the number, and refuses a second booking that day', async () => {
    const again = await book(booking(await prove(), '10:20'));
    expect(again.status).toBe(409);
    expect(
      await count(sql`select count(*) as n from patients where full_name = 'Zoya Fernandes'`),
    ).toBe(1);
  });

  it('records the agreement of someone already registered with none on file', async () => {
    const phone = '+915550007020';
    await test.database.withTenant(clinicId, (tx) =>
      tx.execute(sql`
        insert into patients (id, clinic_id, full_name, phone, sex, date_of_birth, preferred_language)
        values (${newId()}, ${clinicId}, 'Registered Before', ${phone}, 'female', '1993-01-04', 'en')`),
    );
    const input = { phone, fullName: 'Registered Before', date: '2027-01-05' };
    expect((await book(booking(await prove(phone), '10:00', input))).status).toBe(200);
    expect(
      await count(sql`select count(*) as n from consent_events c
        join patients p on p.id = c.patient_id where p.phone = ${phone}`),
    ).toBe(1);
    expect(await count(sql`select count(*) as n from patients where phone = ${phone}`)).toBe(1);
  });

  it('needs a parent to agree for a child', async () => {
    const proof = await prove();
    const child = { fullName: 'Aarav Fernandes', sex: 'male', age: 7 };
    expect((await book(booking(proof, '10:20', child))).status).toBe(422);
    const guardian = { name: 'Zoya Fernandes', relation: 'mother' };
    expect((await book(booking(proof, '10:20', { ...child, guardian }))).status).toBe(200);
  });

  it('stops at the session’s online places', async () => {
    // The morning has five, and two are taken above besides the one at 12:50.
    let last = 200;
    const times = ['10:30', '10:40', '10:50'];
    for (const [index, time] of times.entries()) {
      const phone = `+91555000701${String(index)}`;
      const proof = await prove(phone);
      last = (await book(booking(proof, time, { phone, fullName: `Online ${time}` }))).status;
    }
    expect(last).toBe(409);
    expect((await slotsToday()).filter((time) => time < '13:00')).toEqual([]);
  });

  it('refuses a day further out than the page offers', async () => {
    const far = booking(await prove(), '10:00', { date: '2027-03-01' });
    expect((await book(far)).status).toBe(422);
  });
});

describe('following a visit', () => {
  it('shows the token, those ahead and no name', async () => {
    const id = await test.database.withTenant(clinicId, async (tx) => {
      const result = (await tx.execute(sql`
        select a.id, a.patient_id from appointments a join patients p on p.id = a.patient_id
        where p.full_name = 'Zoya Fernandes' and a.time = '10:00'`)) as unknown as {
        rows: { id: string; patient_id: string }[];
      };
      return result.rows[0];
    });
    const other = (await test.database.withTenant(clinicId, async (tx) => {
      const result = (await tx.execute(
        sql`select id from patients where full_name = 'Aarav Fernandes'`,
      )) as unknown as { rows: { id: string }[] };
      return result.rows[0];
    })) as { id: string };

    const ahead = await arrive(other.id);
    await arrive(id?.patient_id ?? '');
    const mine = await status(id?.id ?? '');
    expect(mine).toMatchObject({
      state: 'token',
      behind: false,
      token: { number: 2, status: 'waiting', ahead: 1, nowSeeing: null },
    });
    expect(mine.token?.wait).toEqual({ state: 'not_started' });
    expect(JSON.stringify(mine)).not.toMatch(/Zoya|Aarav|5550007/);

    // A walk-in follows by the token's own link.
    await execute(test.database, moveToken, {
      actor: desk,
      input: { entryId: ahead.entryId, from: 'waiting', to: 'consulting' },
      idempotencyKey: newId(),
    });
    expect(await status(ahead.entryId)).toMatchObject({
      state: 'token',
      time: null,
      token: { number: 1, status: 'consulting', ahead: null, nowSeeing: 1 },
    });
  });

  it('gives no times on a copy whose hub has gone quiet', async () => {
    await test.database.withTenant(clinicId, async (tx) => {
      await insertSyncHub(tx, { id: newId(), clinicId, name: 'Hub', keyHash: 'a'.repeat(64) });
      await useSyncHubKey(tx, 'a'.repeat(64), new Date());
    });
    const shown = (await query(test.database, readQueue, {
      actor: desk,
      input: { branchId },
    })) as Queue;
    const waiting = shown.entries.find((entry) => entry.status === 'waiting');
    const id = waiting?.id ?? '';
    expect((await status(id)).behind).toBe(false);

    vi.setSystemTime(Date.now() + HUB_QUIET_MS + 1000);
    const old = await status(id);
    expect(old).toMatchObject({ behind: true, token: { wait: null } });
    expect(old.asOf).not.toBeNull();
  });
});

describe('the staff app’s link to the pages', () => {
  it('needs a session', async () => {
    const response = await app.request('/api/site');
    expect(response.status).toBe(401);
    const site: Partial<PublicSite> = (await response.json()) as object;
    expect(site.clinicId).toBeUndefined();
  });

  it('is not served by a hub, which patients cannot reach', async () => {
    const logger = createLogger('error', () => {});
    const auth = createAuth({ database: test.database, sms, logger });
    const hub = createApp({
      config: loadConfig({ CLINICKEL_MODE: 'hub' }),
      logger,
      api: { database: test.database, auth },
    });
    const response = await hub.request('/api/public/clinic', { method: 'POST', body: '{}' });
    expect(response.status).toBe(404);
  });
});
