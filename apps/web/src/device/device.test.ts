import 'fake-indexeddb/auto';
import type { PatientDetails, PatientSummary } from '@clinickel/contracts';
import { newId } from '@clinickel/core';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../auth/api.ts';
import { searchKept } from './search.ts';
import { sendWaiting, withWaiting, type Send } from './send.ts';
import {
  createStore,
  KEEP_MS,
  KEEP_RECORDS,
  type NewEntry,
  type Owner,
  type PatientSummaryBody,
} from './store.ts';

const asha: Owner = { clinicId: 'c1', staffId: 'asha', roles: ['receptionist'] };
const ravi: Owner = { clinicId: 'c1', staffId: 'ravi', roles: ['doctor'] };

const details: PatientDetails = {
  fullName: 'Test Person',
  phone: '+915550001234',
  sex: 'female',
  dateOfBirth: null,
  dateOfBirthEstimated: false,
  preferredLanguage: 'en',
};
const patient = (id: string, changes: Partial<PatientSummary> = {}): PatientSummary => ({
  ...details,
  id,
  registeredAt: '2026-01-01T00:00:00.000Z',
  ...changes,
});

/** The first of a list that the test expects to have something in it. */
async function first<T>(list: Promise<T[]>): Promise<T> {
  const [one] = await list;
  if (!one) throw new Error('empty');
  return one;
}

const fresh = (now?: () => number) => createStore(newId(), now);

type PatientNew = Extract<NewEntry, { body: PatientSummaryBody }>;

const entry = (owner: Owner, changes: Partial<PatientNew> = {}): NewEntry => ({
  key: newId(),
  path: '/api/patients/register',
  body: { ...details, notDuplicates: [] },
  clinicId: owner.clinicId,
  staffId: owner.staffId,
  staffName: owner.staffId,
  ...changes,
});

/** A hub that answers each send with the next of these, and notes what arrived. */
function hub(...answers: (ApiError['code'] | 'ok')[]) {
  const got: { path: string; key: string; staffId: string }[] = [];
  const send: Send = (path, _body, key, staffId) => {
    got.push({ path, key, staffId });
    const answer = answers.shift() ?? 'ok';
    return answer === 'ok' ? Promise.resolve({}) : Promise.reject(new ApiError(answer));
  };
  return { got, send };
}

describe('outbox', () => {
  it('sends in the order made, with the same key after a lost answer', async () => {
    const store = fresh();
    const [one, two] = [entry(asha), entry(asha)];
    await store.add(one);
    await store.add(two);

    const down = hub('unreachable');
    expect(await sendWaiting(store, asha, down.send, newId)).toBe(0);
    expect(down.got).toHaveLength(1);
    expect(await store.entries()).toHaveLength(2);

    const up = hub();
    expect(await sendWaiting(store, asha, up.send, newId)).toBe(2);
    expect(up.got.map((one) => one.key)).toEqual([one.key, two.key]);
    expect(await store.entries()).toEqual([]);
  });

  it('sends a registration before the token asked for after it', async () => {
    const store = fresh();
    await store.holdFor(asha);
    const newPatientId = newId();
    await store.add(entry(asha, { body: { ...details, newPatientId } }));
    await store.add({
      key: newId(),
      path: '/api/queue/check-in',
      body: {
        patientId: newPatientId,
        branchId: 'b1',
        staffId: 'd1',
        date: '2027-01-04',
        lastNumber: 3,
      },
      label: details.fullName,
      clinicId: asha.clinicId,
      staffId: asha.staffId,
      staffName: asha.staffId,
    });
    // A waiting token is not an edit of the patient.
    expect(withWaiting(patient(newPatientId), await store.entries())).toEqual(
      patient(newPatientId),
    );
    const up = hub();
    expect(await sendWaiting(store, asha, up.send, newId)).toBe(2);
    expect(up.got.map((one) => one.path)).toEqual([
      '/api/patients/register',
      '/api/queue/check-in',
    ]);
  });

  it('sends nothing made by someone else', async () => {
    const store = fresh();
    await store.add(entry(asha));
    const up = hub();
    await sendWaiting(store, ravi, up.send, newId);
    expect(up.got).toEqual([]);
    expect(await store.entries()).toHaveLength(1);
  });

  it('keeps a refusal for a person, and goes on to the next entry', async () => {
    const store = fresh();
    await store.add(entry(asha));
    await store.add(entry(asha));
    expect(await sendWaiting(store, asha, hub('conflict').send, newId)).toBe(1);
    const left = await first(store.entries());
    expect(left).toMatchObject({ status: 'refused', code: 'conflict' });

    // Not sent again until someone decides.
    const later = hub();
    await sendWaiting(store, asha, later.send, newId);
    expect(later.got).toEqual([]);

    await store.separate(left.seq, ['other']);
    const again = await first(store.entries());
    expect(again).toMatchObject({ status: 'waiting', body: { notDuplicates: ['other'] } });
    expect(again.key).not.toBe(left.key);
  });

  it('waits out a fault in the hub and a lost session', async () => {
    const store = fresh();
    await store.add(entry(asha));
    for (const code of ['internal', 'unavailable', 'unauthenticated'] as const) {
      await sendWaiting(store, asha, hub(code).send, newId);
      expect((await store.entries())[0]).toMatchObject({ status: 'waiting' });
    }
  });

  it('shows a record with its waiting edits, changing only what was changed', async () => {
    const store = fresh();
    await store.add(
      entry(asha, {
        path: '/api/patients/update',
        body: { ...details, patientId: 'p1', fullName: 'New Name', seen: details },
      }),
    );
    const now = patient('p1', { sex: 'other' });
    expect(withWaiting(now, await store.entries())).toMatchObject({
      fullName: 'New Name',
      sex: 'other',
    });
  });

  it('puts a sent edit into the kept copy', async () => {
    const store = fresh();
    await store.holdFor(asha);
    await store.remember(asha, [patient('p1')]);
    await store.add(
      entry(asha, {
        path: '/api/patients/update',
        body: { ...details, patientId: 'p1', fullName: 'New Name', seen: details },
      }),
    );
    await sendWaiting(store, asha, hub().send, newId);
    expect((await first(store.recent(asha))).summary.fullName).toBe('New Name');
  });
});

describe('outbox when things go wrong', () => {
  /** A hub that saves each key once, as the real one does. */
  function keeping() {
    const saved: string[] = [];
    const send: Send = (_path, _body, key) => {
      if (!saved.includes(key)) saved.push(key);
      return Promise.resolve({});
    };
    return { saved, send };
  }

  it('sends again, under the same key, what a closed tab had already sent', async () => {
    const name = newId();
    const store = createStore(name);
    const one = entry(asha);
    await store.add(one);
    const { saved, send } = keeping();
    // The hub saves it; the tab is closed before it hears so.
    const closed: Send = async (...sent) => {
      await send(...sent);
      store.db.close();
      throw new ApiError('unreachable');
    };
    await sendWaiting(store, asha, closed, newId);

    const reopened = createStore(name);
    expect(await reopened.entries()).toMatchObject([{ key: one.key, status: 'waiting' }]);
    expect(await sendWaiting(reopened, asha, send, newId)).toBe(1);
    expect(saved).toEqual([one.key]);
    expect(await reopened.entries()).toEqual([]);
  });

  it('saves each entry once when two tabs send at the same time', async () => {
    const name = newId();
    const [one, other] = [createStore(name), createStore(name)];
    const made = [entry(asha), entry(asha), entry(asha)];
    for (const each of made) await one.add(each);
    const { saved, send } = keeping();
    await Promise.all([one, other].map((store) => sendWaiting(store, asha, send, newId)));
    expect(saved).toEqual(made.map((each) => each.key));
    expect(await one.entries()).toEqual([]);
  });

  it('still has, in order, what was entered a week ago', async () => {
    let now = Date.parse('2026-03-01T09:00:00Z');
    const store = fresh(() => now);
    const made = [entry(asha), entry(asha)];
    for (const each of made) {
      await store.add(each);
      now += 24 * 3_600_000;
    }
    now += 7 * 24 * 3_600_000;
    // Kept records have expired by now; what waits to be sent never does.
    await store.holdFor(asha);
    expect(await store.recent(asha)).toEqual([]);
    const up = hub();
    expect(await sendWaiting(store, asha, up.send, newId)).toBe(2);
    expect(up.got.map((sent) => sent.key)).toEqual(made.map((each) => each.key));
  });
});

describe('records kept here', () => {
  it('go when someone else signs in, or their roles change; waiting entries stay', async () => {
    const store = fresh();
    for (const next of [ravi, null, { ...asha, roles: ['lab' as const] }]) {
      await store.holdFor(asha);
      await store.remember(asha, [patient('p1')]);
      await store.add(entry(asha));
      await store.holdFor(next);
      expect(await store.db.records.count()).toBe(0);
    }
    expect(await store.entries()).toHaveLength(3);
  });

  it('are not put back by an answer that arrives after sign-out', async () => {
    const store = fresh();
    await store.holdFor(asha);
    await store.holdFor(null);
    await store.remember(asha, [patient('p1')]);
    expect(await store.db.records.count()).toBe(0);
    expect(await store.recent(asha)).toEqual([]);
  });

  it('expire, and are limited in number', async () => {
    let at = 1_000_000_000;
    const store = fresh(() => at);
    await store.holdFor(asha);
    await store.remember(asha, [patient('old')]);
    at += KEEP_MS + 1;
    expect(await store.recent(asha)).toEqual([]);

    const many = Array.from({ length: KEEP_RECORDS + 5 }, (_, i) => patient(`p${String(i)}`));
    await store.remember(asha, many);
    expect(await store.db.records.count()).toBe(KEEP_RECORDS);
  });

  it('keep a full record when a list shows the same patient again', async () => {
    const store = fresh();
    await store.holdFor(asha);
    const profile = {
      patient: patient('p1'),
      family: [],
      duplicates: [],
      merged: [],
    };
    await store.rememberProfile(asha, profile);
    await store.remember(asha, [patient('p1', { fullName: 'Renamed' })]);
    const kept = await first(store.recent(asha));
    expect(kept.profile).toBeDefined();
    expect(kept.summary.fullName).toBe('Renamed');
  });

  it('do not make an old full record look newer than it is', async () => {
    let at = 1_000_000_000;
    const store = fresh(() => at);
    await store.holdFor(asha);
    const profile = { patient: patient('p1'), family: [], duplicates: [], merged: [] };
    await store.rememberProfile(asha, profile);
    at += 60_000;
    await store.remember(asha, [patient('p1')]);
    expect((await first(store.recent(asha))).profileAt).toBe(1_000_000_000);
    at += KEEP_MS;
    await store.remember(asha, [patient('p1')]);
    expect((await first(store.recent(asha))).profile).toBeUndefined();
  });

  it('tells the hub once an hour what was shown while it was away', async () => {
    const store = fresh(() => 7_200_000);
    await store.holdFor(asha);
    await store.sawOffline(asha, ['p1', 'p2']);
    await store.sawOffline(asha, ['p1']);
    await sendWaiting(store, asha, hub('unreachable').send, newId);
    expect(await store.db.views.count()).toBe(2);
    const up = hub();
    await sendWaiting(store, asha, up.send, newId);
    expect(up.got).toMatchObject([{ path: '/api/patients/viewed', staffId: 'asha' }]);
    expect(await store.db.views.count()).toBe(0);
  });

  it('are searched by number or by name', () => {
    const all = [patient('a', { fullName: 'Vidya Gokhale' }), patient('b', { fullName: 'Ravi' })];
    expect(searchKept(all, '1234')).toHaveLength(2);
    expect(searchKept(all, '123')).toEqual([]);
    expect(searchKept(all, 'gokh vid').map((one) => one.id)).toEqual(['a']);
  });
});

describe('templates and usual medicines kept here', () => {
  it('are kept for their doctor alone, and go when someone else signs in', async () => {
    const store = fresh();
    const habits = { templates: [], medicines: [] };
    await store.holdFor(ravi);
    await store.rememberHabits(ravi, habits);
    expect(await store.keptHabits(ravi)).toEqual(habits);
    expect(await store.keptHabits(asha)).toBeUndefined();
    await store.holdFor(asha);
    await store.holdFor(ravi);
    expect(await store.keptHabits(ravi)).toBeUndefined();
  });
});
