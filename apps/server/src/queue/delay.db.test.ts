import { createSmsSimulator } from '@clinickel/adapters';
import type { Delays } from '@clinickel/contracts';
import { newId, NOTICE_VERSION, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, insertSyncHub, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { bookAppointment } from '../appointments/commands.ts';
import { recordConsent, withdrawConsent } from '../consent/commands.ts';
import { createLogger } from '../logger.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import { workOutbox } from '../pipeline/outbox.ts';
import { checkIn } from './commands.ts';
import { delayEvents, deliverDelayMessage } from './delay-delivery.ts';
import { readDelays, tellDelay } from './delay.ts';

let test: TestDatabase;
let branchId = '';
let doctorId = '';
let session = '';
let slots: string[] = [];

// A Monday in India, before the demo doctors begin.
const today = '2027-01-04';
const at = (time: string) => new Date(`${today}T${time}:00+05:30`);

const sms = createSmsSimulator();
const logger = createLogger('error', () => {});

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
) => query(test.database, definition, { actor: actor('receptionist'), input, requestId: newId() });

let people = 0;
async function person(name: string, options: { agrees?: boolean; language?: string } = {}) {
  people += 1;
  const phone = `+91555000${String(7000 + people)}`;
  const { patientId } = (await run(registerPatient, {
    fullName: name,
    phone,
    sex: 'female',
    dateOfBirth: '1990-01-01',
    dateOfBirthEstimated: false,
    preferredLanguage: options.language ?? 'en',
    notDuplicates: [],
  })) as { patientId: string };
  if (options.agrees ?? true) await run(recordConsent, decision(patientId));
  return { patientId, phone };
}

const decision = (patientId: string) => ({
  patientId,
  purpose: 'messages',
  language: 'en',
  method: 'verbal',
  guardian: null,
  noticeLanguage: 'en',
  noticeVersion: NOTICE_VERSION,
});

const book = async (patientId: string, time: string) =>
  (await run(bookAppointment, {
    patientId,
    branchId,
    staffId: doctorId,
    date: today,
    time,
    channel: 'phone',
  })) as { appointmentId: string };

const token = async (patientId: string) =>
  (await run(checkIn, { patientId, branchId, staffId: doctorId, date: today })) as {
    entryId: string;
  };

const tell = (minutes: number, more: object = {}) =>
  run(tellDelay, { branchId, staffId: doctorId, date: today, session, minutes, ...more });

const delays = () => read(readDelays, { branchId }) as Promise<Delays>;

const mine = async () => {
  const doctor = (await delays()).doctors.find((one) => one.staffId === doctorId);
  const found = doctor?.sessions.find((one) => one.starts === session);
  if (!found) throw new Error('The session is not shown');
  return found;
};

const rows = async <Row>(query: ReturnType<typeof sql>) =>
  test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
    const result = (await tx.execute(query)) as unknown as { rows: Row[] };
    return result.rows;
  });

/** What the queue would do: try every message still waiting, once. */
async function deliver() {
  const waiting = await rows<{ id: string }>(
    sql`select id from delay_messages where status = 'queued' order by created_at, id`,
  );
  const outcomes = await Promise.allSettled(
    waiting.map(({ id }) =>
      deliverDelayMessage(
        { database: test.database, sms, logger },
        { clinicId: DEMO_CLINIC_ID, messageId: id },
      ),
    ),
  );
  return outcomes.filter((one) => one.status === 'rejected').length;
}

const statuses = async () =>
  Object.fromEntries(
    (await mine()).recipients.map((one) => [one.name, [one.status, one.why, one.minutes]]),
  );

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('08:00') });
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const [schedule] = await rows<{
    branch_id: string;
    membership_id: string;
    sessions: { day: number; starts: string; slotMinutes: number }[];
  }>(sql`select * from doctor_schedules order by membership_id limit 1`);
  if (!schedule) throw new Error('The demo clinic has no schedule');
  branchId = schedule.branch_id;
  doctorId = schedule.membership_id;
  const monday = schedule.sessions
    .filter((one) => one.day === 1)
    .sort((a, b) => a.starts.localeCompare(b.starts))[0];
  session = monday?.starts ?? '';
  const from = Number(session.slice(0, 2)) * 60 + Number(session.slice(3));
  slots = [0, 1, 2].map((n) => {
    const minute = from + n * (monday?.slotMinutes ?? 0);
    return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  });
}, 60_000);
afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('telling patients that a doctor is late', () => {
  let asha = { patientId: '', phone: '' };
  let bina = { patientId: '', phone: '' };
  let chitra = { patientId: '', phone: '' };

  it('counts those booked and not arrived, and those holding a token', async () => {
    asha = await person('Asha Booked', { language: 'hi' });
    bina = await person('Bina Silent', { agrees: false });
    chitra = await person('Chitra Walkin');
    await book(asha.patientId, slots[1] ?? '');
    await book(bina.patientId, slots[2] ?? '');
    await token(chitra.patientId);

    expect(await mine()).toMatchObject({
      booked: 2,
      waiting: 1,
      told: null,
      seemsLate: false,
      recipients: [],
    });
  });

  it('suggests it once the session is well begun and nobody has been called', async () => {
    const [hours, minutes] = session.split(':');
    vi.setSystemTime(at(`${hours ?? ''}:${String(Number(minutes) + 20).padStart(2, '0')}`));
    expect(await mine()).toMatchObject({ seemsLate: true });
    vi.setSystemTime(at('08:00'));
  });

  it('keeps a message only for those who agreed, and lists the rest to phone', async () => {
    await expect(tell(30)).resolves.toEqual({ queued: 2, toPhone: 1 });
    expect(await statuses()).toEqual({
      'Asha Booked': ['queued', null, 30],
      'Bina Silent': ['not_sent', 'no_consent', 30],
      'Chitra Walkin': ['queued', null, 30],
    });
    expect((await mine()).recipients.find((one) => one.name === 'Bina Silent')?.phone).toBe(
      bina.phone,
    );
    await expect(tell(30)).rejects.toThrow('already been told');
  });

  it('with no internet keeps them waiting, and sends them when it returns', async () => {
    sms.setOffline(true);
    expect(await deliver()).toBe(2);
    expect((await statuses())['Asha Booked']).toEqual(['queued', null, 30]);

    sms.setOffline(false);
    expect(await deliver()).toBe(0);
    expect((await statuses())['Asha Booked']).toEqual(['sent', null, 30]);
    const texts = sms.sent().map((message) => [message.to, message.text]);
    expect(texts).toHaveLength(2);
    expect(texts.find(([to]) => to === asha.phone)?.[1]).toContain('30 मिनट');
    expect(texts.find(([to]) => to === chitra.phone)?.[1]).toContain('your token 1');
    // Nobody's name goes out: others may read the phone.
    expect(JSON.stringify(texts)).not.toMatch(/Asha Booked|Chitra Walkin/);
  });

  it('gives up on one that can no longer help', async () => {
    sms.setOffline(true);
    await tell(45);
    expect(await deliver()).toBe(2);
    // Past the token holder's half hour, before the booked time.
    vi.setSystemTime(at('08:40'));
    expect(await deliver()).toBe(1);
    expect((await statuses())['Chitra Walkin']).toEqual(['not_sent', 'expired', 45]);
    expect((await statuses())['Asha Booked']).toEqual(['queued', null, 45]);
    sms.setOffline(false);
  });

  it('replaces what has not gone when the delay changes', async () => {
    const before = sms.sent().length;
    await tell(60);
    const old = await rows<{ status: string; why: string }>(sql`
      select m.status, m.why from delay_messages m
      join delay_notices n on n.id = m.notice_id
      where n.minutes = 45 and m.patient_id = ${asha.patientId}
    `);
    expect(old).toEqual([{ status: 'not_sent', why: 'superseded' }]);
    expect(await deliver()).toBe(0);
    expect(sms.sent()).toHaveLength(before + 2);
    expect((await mine()).told).toMatchObject({ minutes: 60 });
  });

  it('does not send to someone who has since withdrawn, or arrived', async () => {
    await tell(90);
    await run(withdrawConsent, {
      patientId: chitra.patientId,
      purpose: 'messages',
      language: 'en',
      method: 'verbal',
      guardian: null,
    });
    await token(asha.patientId);
    const before = sms.sent().length;
    expect(await deliver()).toBe(0);
    expect(sms.sent()).toHaveLength(before);
    const settled = await rows<{ why: string }>(sql`
      select m.why from delay_messages m join delay_notices n on n.id = m.notice_id
      where n.minutes = 90 and m.why <> 'no_consent' order by m.why
    `);
    expect(settled).toEqual([{ why: 'not_needed' }]);
  });

  it('says the doctor is on time again only to those who heard otherwise', async () => {
    const dev = await person('Dev Late');
    await book(dev.patientId, slots[0] ?? '');
    // Never told of a delay, so not told it is over.
    await expect(tell(0)).resolves.toEqual({ queued: 1, toPhone: 2 });
    await deliver();
    // Asha, who has since arrived, is told in Hindi that her token stands.
    expect(sms.sent().at(-1)?.text).toContain('अब समय पर');
    expect(sms.sent().at(-1)?.to).toBe(asha.phone);
    expect(sms.sent().map((one) => one.to)).not.toContain(dev.phone);
    await expect(tell(0)).rejects.toThrow('Nobody has been told');
  });

  it('records who said it, what each was to be told and who looked', async () => {
    const actions = await rows<{ action: string; entity_type: string }>(sql`
      select distinct action, entity_type from audit_log where action like 'delay.%'
      order by action, entity_type
    `);
    expect(actions).toEqual([
      { action: 'delay.deliver', entity_type: 'delay_message' },
      { action: 'delay.list', entity_type: 'patient' },
      { action: 'delay.tell', entity_type: 'delay_message' },
      { action: 'delay.tell', entity_type: 'delay_notice' },
    ]);
  });

  it('sends from the queue once the alert is saved', async () => {
    await workOutbox(test.database, delayEvents(test.database), logger);
    await test.database.jobs.workSends((job) =>
      deliverDelayMessage({ database: test.database, sms, logger }, job),
    );
    const before = sms.sent().length;
    await tell(15);
    await vi.waitFor(() => expect(sms.sent().length).toBeGreaterThan(before), { timeout: 20_000 });
  });

  it('refuses another day, an unknown session and a role without the right', async () => {
    await expect(tell(30, { date: '2027-01-03' })).rejects.toThrow('on the day itself');
    await expect(tell(30, { session: '03:00' })).rejects.toThrow('session');
    await expect(tell(30, { session: null })).rejects.toThrow('session');
    await expect(tell(20)).rejects.toThrow();
    await expect(
      run(
        tellDelay,
        { branchId, staffId: doctorId, date: today, session, minutes: 30 },
        actor('accountant'),
      ),
    ).rejects.toThrow();
  });

  it('is not sent from a copy that only follows a hub', async () => {
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      insertSyncHub(tx, {
        clinicId: DEMO_CLINIC_ID,
        name: 'Hub',
        keyHash: 'a'.repeat(64),
      }),
    );
    await expect(tell(30)).rejects.toThrow('hub');
    expect((await delays()).issuedHere).toBe(false);
  });
});
