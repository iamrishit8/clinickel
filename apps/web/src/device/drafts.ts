/**
 * Saving what is typed about a visit: notes and prescriptions. Each change is written to the device
 * first, then sent; the device's copy goes once the hub has it. So a lost connection, a reload or a
 * closed tab loses nothing, and with the hub away the draft waits here.
 */
import type { ErrorCode } from '@clinickel/contracts';
import type { Table } from 'dexie';
import { ApiError } from '../auth/api.ts';
import type { Send } from './send.ts';
import type { Draft, Owner, Store } from './store.ts';

/** No answer that says anything about the draft: it is sent again later. */
const TRY_AGAIN: ReadonlySet<string> = new Set([
  'unreachable',
  'unavailable',
  'unauthenticated',
  'internal',
]);

export const draftId = (owner: Owner, patientId: string, date: string) =>
  `${owner.staffId}:${patientId}:${date}`;

export interface DraftFor {
  patientId: string;
  patientName: string;
  date: string;
}

export interface DraftKind<T> {
  table: (store: Store) => Table<Draft<T>, string>;
  path: string;
  /** What the request holds, besides the patient and the date. */
  body: (seen: T, now: T) => object;
  same: (a: T, b: T) => boolean;
  /** What was typed, brought up to date with what is saved now. */
  rebase: (base: T, text: T, saved: T) => { base: T; text: T };
}

export function draftsOf<T>(kind: DraftKind<T>) {
  const { table, same, rebase } = kind;
  const change = <R>(store: Store, work: (drafts: Table<Draft<T>, string>) => Promise<R>) =>
    store.db.transaction('rw', table(store), () => work(table(store)));

  /** Keeps what is on screen now. `before` is what was there until this change. */
  const type = (
    store: Store,
    owner: Owner & { fullName: string },
    about: DraftFor,
    before: T,
    after: T,
  ) =>
    change(store, async (drafts) => {
      const id = draftId(owner, about.patientId, about.date);
      const { clinicId, staffId, fullName: staffName } = owner;
      const draft = await drafts.get(id);
      await drafts.put(
        draft
          ? { ...draft, text: after }
          : {
              ...about,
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

  const discard = (store: Store, id: string) => change(store, (drafts) => drafts.delete(id));

  const changeOne = (store: Store, id: string, changes: Partial<Draft<T>>) =>
    change(store, async (drafts) => {
      const draft = await drafts.get(id);
      if (draft) await drafts.put({ ...draft, ...changes });
    });

  /** A refused draft, to be tried again. */
  const retry = (store: Store, id: string) =>
    changeOne(store, id, { status: 'waiting', code: undefined });

  /**
   * After a clash: what was typed here is laid over what is saved, and sent. Resolves to the draft
   * as it now stands on this screen.
   */
  const keepMine = (store: Store, id: string, saved: T) =>
    change(store, async (drafts) => {
      const draft = await drafts.get(id);
      if (!draft) return saved;
      const { text } = rebase(draft.base, draft.text, saved);
      await drafts.put({
        ...draft,
        base: saved,
        text,
        sending: undefined,
        status: 'waiting',
        code: undefined,
      });
      return text;
    });

  /**
   * The hub has just shown `saved`. Resolves to the draft as it now stands on this screen, or
   * undefined where the device holds none.
   */
  const refresh = (store: Store, id: string, saved: T | undefined) =>
    change(store, async (drafts) => {
      const draft = await drafts.get(id);
      // One that may have reached the hub is left exactly as it is.
      if (!draft || saved === undefined || draft.sending) return draft?.text;
      const next = rebase(draft.base, draft.text, saved);
      await drafts.put({ ...draft, ...next });
      return next.text;
    });

  /** The request to make for a draft, decided and remembered before anything leaves. */
  const nextRequest = (store: Store, owner: Owner, id: string, newKey: () => string) =>
    change(store, async (drafts) => {
      const draft = await drafts.get(id);
      if (!draft || draft.status === 'refused') return undefined;
      if (draft.staffId !== owner.staffId || draft.clinicId !== owner.clinicId) return undefined;
      if (draft.sending) return { draft, sending: draft.sending };
      if (same(draft.text, draft.base)) {
        await drafts.delete(id);
        return undefined;
      }
      const sending = { key: newKey(), seen: draft.base, note: draft.text };
      await drafts.put({ ...draft, sending });
      return { draft, sending };
    });

  /** The hub has `saved`. Anything typed since it left stays, to be sent next. */
  const confirm = (store: Store, id: string, key: string, saved: T) =>
    change(store, async (drafts) => {
      const draft = await drafts.get(id);
      if (draft?.sending?.key !== key) return;
      if (same(draft.text, saved)) return drafts.delete(id);
      await drafts.put({ ...draft, base: saved, sending: undefined, unreached: false });
    });

  async function attempt(store: Store, owner: Owner, id: string, send: Send, newKey: () => string) {
    const request = await nextRequest(store, owner, id, newKey);
    if (!request) return;
    const { draft, sending } = request;
    const { key, seen, note } = sending;
    const { patientId, date, staffId } = draft;
    try {
      await send(kind.path, { patientId, date, ...kind.body(seen, note) }, key, staffId);
    } catch (thrown) {
      const code: ErrorCode | 'unreachable' = thrown instanceof ApiError ? thrown.code : 'internal';
      await changeOne(
        store,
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

  /** Sends one draft. Calls for the same draft take turns. */
  function sendOne(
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

  async function sendAll(store: Store, owner: Owner, send: Send, newKey: () => string) {
    for (const draft of await table(store).toArray()) {
      await sendOne(store, owner, draft.id, send, newKey);
    }
  }

  return { type, discard, retry, keepMine, refresh, send: sendOne, sendAll };
}

export type Drafts<T> = ReturnType<typeof draftsOf<T>>;

/** Whether a draft is worth telling about: not one that is just on its way. */
export const isStuck = (draft: Draft<unknown>) =>
  draft.status === 'refused' || draft.unreached === true;
