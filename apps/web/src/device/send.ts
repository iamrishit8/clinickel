/** Sending what waits on this device, oldest first, as the person who is signed in. */
import type { ErrorCode, PatientDetails } from '@clinickel/contracts';
import { ApiError } from '../auth/api.ts';
import { detailsOf } from '../patients/details.ts';
import { ink } from './ink.ts';
import { notes } from './notes.ts';
import { prescriptions } from './prescriptions.ts';
import { isPatientEntry, type Entry, type Owner, type PatientEntry, type Store } from './store.ts';

export type Send = (path: string, body: unknown, key: string, staffId: string) => Promise<unknown>;

/** Nothing more can be sent now. */
const STOP: ReadonlySet<string> = new Set(['unavailable', 'unauthenticated']);

const codeOf = (thrown: unknown): ErrorCode | 'unreachable' =>
  thrown instanceof ApiError ? thrown.code : 'internal';

export const mine = (owner: Owner) => (entry: Pick<Entry, 'clinicId' | 'staffId'>) =>
  entry.clinicId === owner.clinicId && entry.staffId === owner.staffId;

/** The record as it will be once its waiting edits reach the hub. */
export function withWaiting<Patient extends PatientDetails & { id: string }>(
  patient: Patient,
  entries: readonly Entry[],
): Patient {
  return entries
    .filter(isPatientEntry)
    .filter((one) => one.status === 'waiting' && one.body.patientId === patient.id)
    .reduce((now, { body }) => ({ ...now, ...editOf(body) }), patient);
}

/** Only what the person changed, as the hub will apply it. */
function editOf({ seen, ...sent }: PatientEntry['body']) {
  const after = detailsOf(sent);
  const changed = Object.entries(after).filter(
    ([field, value]) => !seen || seen[field as keyof PatientDetails] !== value,
  );
  return Object.fromEntries(changed) as Partial<PatientDetails>;
}

async function sendViews(store: Store, owner: Owner, send: Send, newKey: () => string) {
  const views = await store.db.views.filter((view) => view.staffId === owner.staffId).toArray();
  // In small lots, as the hub takes them.
  for (let from = 0; from < views.length; from += 100) {
    const lot = views.slice(from, from + 100);
    try {
      const body = {
        views: lot.map(({ patientId, at }) => ({ patientId, at: new Date(at).toISOString() })),
      };
      await send('/api/patients/viewed', body, newKey(), owner.staffId);
    } catch (thrown) {
      // Kept for the next try, unless the hub has no such records at all.
      if (codeOf(thrown) !== 'not_found') return;
    }
    await store.db.views.bulkDelete(lot.map((v) => [v.staffId, v.patientId, v.hour]));
  }
}

/** How many entries reached the hub. */
export async function sendWaiting(
  store: Store,
  owner: Owner,
  send: Send,
  newKey: () => string,
): Promise<number> {
  let sent = 0;
  const waiting = (await store.entries()).filter(
    (entry) => entry.status === 'waiting' && mine(owner)(entry),
  );
  for (const entry of waiting) {
    try {
      await send(entry.path, entry.body, entry.key, entry.staffId);
    } catch (thrown) {
      const code = codeOf(thrown);
      if (code === 'unreachable' || STOP.has(code)) return sent;
      // A fault in the hub may pass: the entry waits. A refusal needs a person.
      if (code !== 'internal') {
        await store.db.outbox.update(entry.seq, { status: 'refused', code });
      }
      continue;
    }
    await store.discard(entry.seq);
    sent++;
    await applyToKept(store, owner, entry);
  }
  await notes.sendAll(store, owner, send, newKey);
  await prescriptions.sendAll(store, owner, send, newKey);
  await ink.sendAll(store, owner, send, newKey);
  await sendViews(store, owner, send, newKey);
  return sent;
}

/** So that a copy kept here does not go back to the old details after its edit is sent. */
async function applyToKept(store: Store, owner: Owner, entry: Entry) {
  if (!isPatientEntry(entry)) return;
  const id = entry.body.patientId;
  const kept = id ? await store.db.records.get(id) : undefined;
  if (!kept) return;
  await store.patch(owner, withWaiting(kept.summary, [{ ...entry, status: 'waiting' }]));
}
