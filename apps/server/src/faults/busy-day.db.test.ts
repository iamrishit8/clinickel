/**
 * Phase 4's exit test: a simulated 80-patient day with an outage in the middle finishes with no
 * duplicate or lost tokens.
 *
 * Two desks work through the hub's HTTP routes. The internet goes first; then the desks also lose
 * the hub, and keep their requests as the web app's outbox does (same key, oldest first), one of
 * them after the hub had already saved it. The hub restarts, the kept requests arrive from both
 * desks at once, and then arrive again. The browser's side of that is tested in `web`.
 */
import { createSmsSimulator } from '@clinickel/adapters';
import type { Board, ClinicSetup, Queue } from '@clinickel/contracts';
import { newId } from '@clinickel/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { bookAppointment } from '../appointments/commands.ts';
import { createAuth } from '../auth/service.ts';
import { sha256 } from '../auth/secrets.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { execute } from '../pipeline/command.ts';
import { checkIn } from '../queue/commands.ts';
import { syncOnce } from '../sync/exchange.ts';
import { clinicId, contents, newPatient, owner, startPair } from '../sync/testing.ts';

const PATIENTS = 80;
const BOOKED_AT_DESK = 24;
const BOOKED_IN_CLOUD = 2;
/** Arrivals during which each outage lasts: from the first, up to but not including the second. */
const NO_INTERNET = [25, 65] as const;
const NO_HUB = [45, 65] as const;
const today = '2027-01-04';

let pair: Awaited<ReturnType<typeof startPair>>;
const sms = createSmsSimulator();
const quiet = createLogger('error', () => {});

/** The hub's server, as started afresh: what it remembers is in its database. */
function startHub() {
  const auth = createAuth({ database: pair.hub.database, sms, logger: quiet });
  const config = loadConfig({ CLINICKEL_MODE: 'hub' });
  return createApp({ config, logger: quiet, api: { database: pair.hub.database, auth } });
}
let hub: ReturnType<typeof startHub>;

let clock = Date.parse(`${today}T08:00:00+05:30`);
const later = (minutes: number) => {
  clock += minutes * 60_000;
  vi.setSystemTime(clock);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  pair = await startPair();
  await syncOnce(pair.hub.database, clinicId, pair.link);
  hub = startHub();
});

afterAll(async () => {
  vi.useRealTimers();
  await pair.hub.database.close();
  await pair.cloud.database.close();
});

interface Kept {
  path: string;
  body: object;
  key: string;
}

/** A browser at a desk, with what it keeps while the hub is away. */
async function signIn(phone: string) {
  const cookies = new Map<string, string>();
  const send = async (path: string, body: object | undefined, key = newId()) => {
    const response = await hub.request(path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': key,
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    for (const header of response.headers.getSetCookie()) {
      const [name = '', value = ''] = (header.split(';')[0] ?? '').split('=');
      cookies.set(name, value);
    }
    return { status: response.status, answer: (await response.json()) as unknown };
  };
  const ok = async <Answer>(path: string, body?: object, key?: string) => {
    const { status, answer } = await send(path, body, key);
    expect(status, `${path} ${JSON.stringify(answer)}`).toBe(200);
    return answer as Answer;
  };
  await ok('/api/auth/code', { phone });
  await ok('/api/auth/verify', { phone, code: sms.sent().at(-1)?.text.slice(0, 6) });
  /** The highest number shown here, for each doctor. */
  const seen = new Map<string, number>();
  const saw = (staffId: string, number: number) =>
    seen.set(staffId, Math.max(number, seen.get(staffId) ?? 0));
  return {
    send,
    ok,
    saw,
    lastNumber: (staffId: string) => seen.get(staffId) ?? 0,
    kept: [] as Kept[],
  };
}
type Desk = Awaited<ReturnType<typeof signIn>>;

const FIRST = ['Asha', 'Bela', 'Chand', 'Devi', 'Esha', 'Farid', 'Gauri', 'Hari', 'Indu', 'Jaya'];
const LAST = ['Patil', 'Shinde', 'Khan', 'Rao', 'Iyer', 'Naik', 'Bose', 'Gill'];

/** Every seventh is over sixty. */
const person = (index: number) => ({
  ...newPatient(
    `${FIRST[index % FIRST.length] ?? ''} ${LAST[Math.floor(index / FIRST.length)] ?? ''}`,
    `555002${String(1000 + index)}`,
  ),
  dateOfBirth: `${String((index % 7 === 0 ? 1945 : 1975) + (index % 20))}-0${String(1 + (index % 9))}-1${String(index % 10)}`,
});

describe('an 80-patient day with an outage in the middle', () => {
  it('gives every patient exactly one token, and hub and cloud agree', async () => {
    const desk = await signIn('+915550000103');
    const otherDesk = await signIn('+915550000104');
    const { doctors } = await desk.ok<ClinicSetup>('/api/identity/setup');
    const { branches } = await desk.ok<{ branches: { id: string }[] }>('/api/identity/clinic');
    const branchId = branches[0]?.id ?? '';
    const staff = doctors.map((one) => one.staffId);
    expect(staff).toHaveLength(3);
    const doctorOf = (index: number) => staff[index % staff.length] ?? '';

    const ids = new Map<number, string>();
    const register = async (at: Desk, index: number) => {
      const done = await at.ok<{ result: { patientId: string } }>(
        '/api/patients/register',
        person(index),
      );
      ids.set(index, done.result.patientId);
    };

    // Booked ahead: by telephone on the hub before the day starts, in the evening session.
    for (let index = 0; index < BOOKED_AT_DESK + BOOKED_IN_CLOUD; index++) {
      await register(desk, index);
    }
    const slot = (index: number) => ({
      patientId: ids.get(index) ?? '',
      branchId,
      staffId: doctorOf(index),
      date: today,
      time: `${String(18 + Math.floor(index / 18))}:${String(Math.floor(index / 3) % 6)}0`,
      channel: 'phone' as const,
    });
    for (let index = 0; index < BOOKED_AT_DESK; index++) {
      await desk.ok('/api/appointments/book', slot(index));
    }
    await syncOnce(pair.hub.database, clinicId, pair.link);

    const screen = await desk.ok<{ result: { screenId: string } }>('/api/queue/add-screen', {
      branchId,
      languages: 'en',
      showNames: false,
      secretHash: sha256('a'.repeat(64)),
    });

    /** The number each patient was told, by patient. */
    const told = new Map<string, number>();
    const answers = new Map<string, unknown>();
    const arrival = (at: Desk, index: number) => ({
      patientId: ids.get(index) ?? '',
      branchId,
      staffId: doctorOf(index),
      date: today,
      lastNumber: at.lastNumber(doctorOf(index)),
    });
    const heard = (at: Desk, body: { patientId: string; staffId: string }, answer: unknown) => {
      const { number } = (answer as { result: { number: number } }).result;
      told.set(body.patientId, number);
      at.saw(body.staffId, number);
    };
    const give = async (at: Desk, index: number) => {
      const body = arrival(at, index);
      heard(at, body, await at.ok('/api/queue/check-in', body));
    };

    const day = async () => {
      const queue = await desk.ok<Queue>('/api/queue/day', { branchId });
      expect(queue.entries.filter((one) => one.repeated)).toEqual([]);
      for (const one of queue.entries) desk.saw(one.staffId, one.number);
      return queue;
    };
    const move = (entryId: string, from: string, to: string) =>
      desk.ok('/api/queue/move', { entryId, from, to });
    /** One doctor finishes with whoever is in, and calls the next in turn. */
    const callNext = async (staffId: string) => {
      const theirs = (await day()).entries.filter((one) => one.staffId === staffId);
      const inside = theirs.find((one) => one.status === 'consulting');
      if (inside) await move(inside.id, 'consulting', 'done');
      const next = theirs.find((one) => one.turn === 1);
      if (next) await move(next.id, next.status, 'consulting');
      return Boolean(inside ?? next);
    };
    const checkBoard = async () => {
      const board = await desk.ok<Board>('/api/tv/board', {
        clinicId,
        screenId: screen.result.screenId,
        secret: 'a'.repeat(64),
      });
      for (const doctor of board.doctors) {
        const shown = [...doctor.withDoctor, ...doctor.atVitals, ...doctor.next].map(
          (token) => token.number,
        );
        expect(new Set(shown).size).toBe(shown.length);
      }
    };

    const online = { ...pair.link };
    const cutOff = () => Promise.reject(new TypeError('fetch failed'));
    const noInternet = { pull: cutOff, push: cutOff, pullLog: cutOff, pushLog: cutOff };
    let link = online;
    let refusedLater = 0;
    let emergencies = 0;
    let askedTwice = false;

    /** Both desks send what they kept, each oldest first, at the same time. */
    const sendKept = () =>
      Promise.all(
        [desk, otherDesk].map(async (at) => {
          for (const { path, body, key } of at.kept) {
            const { status, answer } = await at.send(path, body, key);
            if (status === 409) {
              refusedLater++;
              continue;
            }
            expect(status, `${path} ${JSON.stringify(answer)}`).toBe(200);
            // Sent a second time, the same answer comes back and nothing is done again.
            if (answers.has(key)) expect(answer).toEqual(answers.get(key));
            answers.set(key, answer);
            if (path === '/api/queue/check-in') {
              heard(at, body as { patientId: string; staffId: string }, answer);
            }
          }
        }),
      );

    // Those booked arrive spread through the day; the others walk in.
    const order = Array.from({ length: PATIENTS }, (_, at) => (at * 27) % PATIENTS);
    expect(new Set(order).size).toBe(PATIENTS);

    for (const [turn, index] of order.entries()) {
      later(6);
      const at = turn % 2 === 0 ? desk : otherDesk;

      if (turn === NO_INTERNET[0]) {
        link = noInternet;
        // The cloud goes on taking bookings, but gives no token.
        for (let extra = BOOKED_AT_DESK; extra < BOOKED_AT_DESK + BOOKED_IN_CLOUD; extra++) {
          await execute(pair.cloud.database, bookAppointment, { actor: owner, input: slot(extra) });
        }
        await expect(
          execute(pair.cloud.database, checkIn, {
            actor: owner,
            input: arrival(desk, BOOKED_AT_DESK),
          }),
        ).rejects.toThrow('hub');
      }

      if (turn === NO_HUB[1]) {
        link = online;
        hub = startHub();
        await sendKept();
        await sendKept();
      }

      if (turn >= NO_HUB[0] && turn < NO_HUB[1]) {
        const known = ids.has(index);
        if (!known) {
          const newPatientId = newId();
          const body = { ...person(index), newPatientId };
          const kept = { path: '/api/patients/register', body, key: newId() };
          // The first request of the outage was saved, but its answer never arrived.
          if (at.kept.length === 0) await at.ok(kept.path, kept.body, kept.key);
          at.kept.push(kept);
          ids.set(index, newPatientId);
        }
        const body = arrival(at, index);
        const kept = { path: '/api/queue/check-in', body, key: newId() };
        at.kept.push(kept);
        // The Wi-Fi flickers: the hub saves all this desk has, and no answer gets back.
        if (turn === NO_HUB[0] + 2) {
          for (const one of at.kept) await at.ok(one.path, one.body, one.key);
        }
        // The other desk, knowing nothing of this one, asks for a patient it can also find.
        if (known && !askedTwice) {
          askedTwice = true;
          const other = at === desk ? otherDesk : desk;
          other.kept.push({ ...kept, body: arrival(other, index), key: newId() });
        }
        continue;
      }

      if (!ids.has(index)) await register(at, index);
      await give(at, index);

      if (turn % 30 === 9) {
        const entry = (await day()).entries.find((one) => one.turn !== null && one.turn > 1);
        if (entry) {
          await desk.ok('/api/queue/priority', {
            entryId: entry.id,
            from: entry.priority,
            to: 'emergency',
            reason: 'Chest pain',
          });
          emergencies++;
        }
      }
      if (turn % 5 === 0) {
        const entry = (await day()).entries.find((one) => one.status === 'waiting');
        if (entry) await move(entry.id, 'waiting', 'vitals');
      }
      await callNext(doctorOf(turn));
      if (turn % 10 === 0) {
        await checkBoard();
        if (link === online) await syncOnce(pair.hub.database, clinicId, link);
        else await expect(syncOnce(pair.hub.database, clinicId, link)).rejects.toThrow();
      }
    }

    for (const staffId of staff) {
      while (await callNext(staffId)) later(5);
    }

    // The one asked for at both desks was refused once, each time everything was sent.
    expect(refusedLater).toBe(2);
    expect(emergencies).toBeGreaterThan(0);

    const tokens = await pair.hub.asOwner<{
      patient_id: string;
      membership_id: string;
      number: number;
      status: string;
    }>('select patient_id, membership_id, number, status from queue_entries order by number');
    expect(tokens).toHaveLength(PATIENTS);
    expect(new Set(tokens.map((one) => one.patient_id))).toEqual(new Set(ids.values()));
    for (const staffId of staff) {
      const numbers = tokens
        .filter((one) => one.membership_id === staffId)
        .map((one) => one.number);
      expect(numbers).toEqual(numbers.map((_, at) => at + 1));
    }
    // Every number a desk was told is the one on record.
    expect(told.size).toBe(PATIENTS);
    for (const token of tokens) expect(token.number).toBe(told.get(token.patient_id));
    expect(new Set(tokens.map((one) => one.status))).toEqual(new Set(['done']));

    const booked = await pair.hub.asOwner<{ status: string }>('select status from appointments');
    expect(booked).toHaveLength(BOOKED_AT_DESK + BOOKED_IN_CLOUD);
    expect(new Set(booked.map((one) => one.status))).toEqual(new Set(['attended']));

    expect(await syncOnce(pair.hub.database, clinicId, pair.link)).toMatchObject({ held: 0 });
    const onHub = await contents(pair.hub);
    const inCloud = await contents(pair.cloud);
    expect(onHub.queue_entries).toHaveLength(PATIENTS);
    expect(onHub).toEqual(inCloud);
  }, 120_000);
});
