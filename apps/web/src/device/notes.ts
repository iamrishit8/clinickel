/**
 * Saving visit notes as they are typed. Each change is written to the device first, then sent; the
 * device's copy goes once the hub has it. So a lost connection, a reload or a closed tab loses
 * nothing, and with the hub away the note waits here.
 */
import type { ErrorCode, NoteText } from '@clinickel/contracts';
import { NOTE_SECTIONS, rebaseNote, sameNote } from '@clinickel/core';
import { ApiError } from '../auth/api.ts';
import type { Send } from './send.ts';
import type { NoteDraft, Owner, Store } from './store.ts';

/** No answer that says anything about the note: it is sent again later. */
const TRY_AGAIN: ReadonlySet<string> = new Set([
  'unreachable',
  'unavailable',
  'unauthenticated',
  'internal',
]);

export const noteId = (owner: Owner, patientId: string, date: string) =>
  `${owner.staffId}:${patientId}:${date}`;

export interface NoteFor {
  patientId: string;
  patientName: string;
  date: string;
}

/** Keeps what is on screen now. `before` is what was there until this change. */
export function typeNote(
  store: Store,
  owner: Owner & { fullName: string },
  note: NoteFor,
  before: NoteText,
  after: NoteText,
) {
  const id = noteId(owner, note.patientId, note.date);
  const { clinicId, staffId, fullName: staffName } = owner;
  return store.db.transaction('rw', store.db.notes, async () => {
    const draft = await store.db.notes.get(id);
    await store.db.notes.put(
      draft
        ? { ...draft, text: after }
        : {
            ...note,
            id,
            clinicId,
            staffId,
            staffName,
            base: before,
            text: after,
            status: 'waiting',
          },
    );
  });
}

export const discardNote = (store: Store, id: string) => store.db.notes.delete(id);

/** A refused note, to be tried again. */
export const retryNote = (store: Store, id: string) =>
  store.db.notes.update(id, { status: 'waiting', code: undefined });

/**
 * After a clash: what was typed here is laid over what is saved, and sent. Resolves to the note
 * as it now stands on this screen.
 */
export function keepMine(store: Store, id: string, saved: NoteText) {
  return store.db.transaction('rw', store.db.notes, async () => {
    const draft = await store.db.notes.get(id);
    if (!draft) return saved;
    const text = rebaseNote(draft.base, draft.text, saved);
    await store.db.notes.put({
      ...draft,
      base: saved,
      text,
      sending: undefined,
      status: 'waiting',
      code: undefined,
    });
    return text;
  });
}

/**
 * The hub has just shown `saved`: sections not touched here take its text. Resolves to the note as
 * it now stands on this screen, or undefined where the device holds none.
 */
export function refreshNote(store: Store, id: string, saved: NoteText | undefined) {
  return store.db.transaction('rw', store.db.notes, async () => {
    const draft = await store.db.notes.get(id);
    // One that may have reached the hub is left exactly as it is.
    if (!draft || !saved || draft.sending) return draft?.text;
    const text = rebaseNote(draft.base, draft.text, saved);
    const base = { ...draft.base };
    for (const section of NOTE_SECTIONS) {
      if (draft.text[section] === draft.base[section]) base[section] = saved[section];
    }
    await store.db.notes.put({ ...draft, base, text });
    return text;
  });
}

/** The request to make for a draft, decided and remembered before anything leaves. */
function nextRequest(store: Store, owner: Owner, id: string, newKey: () => string) {
  return store.db.transaction('rw', store.db.notes, async () => {
    const draft = await store.db.notes.get(id);
    if (!draft || draft.status === 'refused') return undefined;
    if (draft.staffId !== owner.staffId || draft.clinicId !== owner.clinicId) return undefined;
    if (draft.sending) return { draft, sending: draft.sending };
    if (sameNote(draft.text, draft.base)) {
      await store.db.notes.delete(id);
      return undefined;
    }
    const sending = { key: newKey(), seen: draft.base, note: draft.text };
    await store.db.notes.put({ ...draft, sending });
    return { draft, sending };
  });
}

/** The hub has `saved`. Anything typed since it left stays, to be sent next. */
function confirm(store: Store, id: string, key: string, saved: NoteText) {
  return store.db.transaction('rw', store.db.notes, async () => {
    const draft = await store.db.notes.get(id);
    if (draft?.sending?.key !== key) return;
    if (sameNote(draft.text, saved)) return store.db.notes.delete(id);
    await store.db.notes.put({ ...draft, base: saved, sending: undefined, unreached: false });
  });
}

async function attempt(store: Store, owner: Owner, id: string, send: Send, newKey: () => string) {
  const request = await nextRequest(store, owner, id, newKey);
  if (!request) return;
  const { draft, sending } = request;
  const { key, seen, note } = sending;
  const { patientId, date, staffId } = draft;
  try {
    await send('/api/clinical/save-note', { patientId, date, seen, note }, key, staffId);
  } catch (thrown) {
    const code: ErrorCode | 'unreachable' = thrown instanceof ApiError ? thrown.code : 'internal';
    await store.db.notes.update(
      id,
      code === 'unreachable' || TRY_AGAIN.has(code)
        ? { unreached: true }
        : { status: 'refused', code, sending: undefined, unreached: false },
    );
    return;
  }
  await confirm(store, id, key, note);
}

const queued = new Map<string, Promise<void>>();

/** Sends one note. Calls for the same note take turns. */
export function sendNote(
  store: Store,
  owner: Owner,
  id: string,
  send: Send,
  newKey: () => string,
): Promise<void> {
  const next = (queued.get(id) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => attempt(store, owner, id, send, newKey));
  queued.set(id, next);
  return next;
}

export async function sendNotes(store: Store, owner: Owner, send: Send, newKey: () => string) {
  for (const draft of await store.db.notes.toArray()) {
    await sendNote(store, owner, draft.id, send, newKey);
  }
}

/** Whether a note is worth telling about: not one that is just on its way. */
export const isStuck = (draft: NoteDraft) => draft.status === 'refused' || draft.unreached === true;
