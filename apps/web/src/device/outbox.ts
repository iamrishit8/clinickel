/** The outbox as screens see it. Sending runs while someone is signed in. */
import type { Identity } from '@clinickel/contracts';
import { newId } from '@clinickel/core';
import { liveQuery } from 'dexie';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { post } from '../auth/api.ts';
import { ink } from './ink.ts';
import { notes } from './notes.ts';
import { prescriptions } from './prescriptions.ts';
import { mine, sendWaiting, type Send } from './send.ts';
import {
  device,
  type Entry,
  type InkDraft,
  type NewEntry,
  type NoteDraft,
  type PrescriptionDraft,
} from './store.ts';

const TRY_EVERY_MS = 10_000;

/** An entry before it is stamped with who made it. */
type Unsigned<E> = E extends unknown ? Omit<E, 'clinicId' | 'staffId' | 'staffName'> : never;

export interface Outbox {
  owner: Identity;
  /** The signed-in person's entries, waiting or refused. */
  entries: Entry[];
  /** Waiting entries of other people who used this device, which only they can send. */
  others: Entry[];
  /** The signed-in person's visit notes that the hub does not have yet. */
  notes: NoteDraft[];
  otherNotes: NoteDraft[];
  /** The same of their prescriptions. */
  scripts: PrescriptionDraft[];
  otherScripts: PrescriptionDraft[];
  /** The same of their handwriting. */
  ink: InkDraft[];
  otherInk: InkDraft[];
  /** Sends one note now. */
  sendNote(id: string): void;
  sendScript(id: string): void;
  sendInk(id: string): void;
  /** Grows each time entries reach the hub, so screens can read again. */
  sent: number;
  /** Keeps an entry to send. False when this browser cannot keep anything. */
  add(entry: Unsigned<NewEntry>): Promise<boolean>;
  send(): void;
}

const Context = createContext<Outbox | undefined>(undefined);
export const OutboxProvider = Context.Provider;

export function useOutbox() {
  const outbox = useContext(Context);
  if (!outbox) throw new Error('No outbox');
  return outbox;
}

const sendNow: Send = (path, body, key, staffId) => post(path, body, key, staffId);

// One round at a time: a second start would send the same entries again.
let round: Promise<number> | undefined;

export function useOutboxFor(owner: Identity, connected: boolean): Outbox {
  const [all, setAll] = useState<Entry[]>([]);
  const [sent, setSent] = useState(0);
  const [drafts, setDrafts] = useState<NoteDraft[]>([]);

  const [written, setWritten] = useState<PrescriptionDraft[]>([]);
  const [drawn, setDrawn] = useState<InkDraft[]>([]);

  useEffect(() => {
    const watched = [
      liveQuery(() => device.db.notes.toArray()).subscribe({
        next: setDrafts,
        error: () => setDrafts([]),
      }),
      liveQuery(() => device.db.prescriptions.toArray()).subscribe({
        next: setWritten,
        error: () => setWritten([]),
      }),
      liveQuery(() => device.db.ink.toArray()).subscribe({
        next: setDrawn,
        error: () => setDrawn([]),
      }),
    ];
    return () => watched.forEach((one) => one.unsubscribe());
  }, []);

  const sendNote = useCallback(
    (id: string) => void notes.send(device, owner, id, sendNow, newId).catch(() => undefined),
    [owner],
  );
  const sendScript = useCallback(
    (id: string) =>
      void prescriptions.send(device, owner, id, sendNow, newId).catch(() => undefined),
    [owner],
  );

  const sendInk = useCallback(
    (id: string) => void ink.send(device, owner, id, sendNow, newId).catch(() => undefined),
    [owner],
  );

  useEffect(() => {
    const watched = liveQuery(() => device.entries()).subscribe({
      next: setAll,
      error: () => setAll([]),
    });
    return () => watched.unsubscribe();
  }, []);

  const send = useCallback(() => {
    if (round) return;
    round = sendWaiting(device, owner, sendNow, newId);
    void round
      .then((count) => count > 0 && setSent((total) => total + count))
      .catch(() => undefined)
      .finally(() => (round = undefined));
  }, [owner]);

  useEffect(() => {
    if (!connected) return;
    send();
    const timer = setInterval(send, TRY_EVERY_MS);
    return () => clearInterval(timer);
  }, [connected, send]);

  const add = useCallback<Outbox['add']>(
    async (entry) => {
      try {
        const { clinicId, staffId, fullName } = owner;
        await device.add({ ...entry, clinicId, staffId, staffName: fullName });
      } catch {
        return false;
      }
      // Asks the browser not to clear it when space runs low.
      void navigator.storage?.persist?.().catch(() => false);
      send();
      return true;
    },
    [owner, send],
  );

  return useMemo(
    () => ({
      owner,
      entries: all.filter(mine(owner)),
      others: all.filter((entry) => !mine(owner)(entry)),
      notes: drafts.filter(mine(owner)),
      otherNotes: drafts.filter((draft) => !mine(owner)(draft)),
      scripts: written.filter(mine(owner)),
      otherScripts: written.filter((draft) => !mine(owner)(draft)),
      ink: drawn.filter(mine(owner)),
      otherInk: drawn.filter((draft) => !mine(owner)(draft)),
      sendNote,
      sendScript,
      sendInk,
      sent,
      add,
      send,
    }),
    [owner, all, drafts, written, drawn, sendNote, sendScript, sendInk, sent, add, send],
  );
}
