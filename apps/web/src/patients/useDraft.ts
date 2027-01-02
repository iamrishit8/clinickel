/**
 * Today's note or prescription as a screen holds it. Every change goes to the device first and then
 * to the hub (`device/drafts.ts`), so there is no save button and nothing to lose.
 */
import type { PatientSummary } from '@clinickel/contracts';
import { todayInIndia } from '@clinickel/core';
import { useEffect, useRef, useState } from 'react';
import { draftId, type Drafts } from '../device/drafts.ts';
import { useOutbox } from '../device/outbox.ts';
import { device, type Draft } from '../device/store.ts';
import { useAnswer } from './useAnswer.ts';

/** Long enough not to send every word, short enough that little is ever waiting. */
const PAUSE_MS = 1500;

interface Open<T> {
  date: string;
  value: T;
  /** What the hub has for this date has been seen. */
  loaded: boolean;
}

export function useDraft<T, Answer extends { today: string; mine: T }>({
  patient,
  path,
  kind,
  waiting,
  send,
  empty,
  records = 0,
}: {
  patient: PatientSummary;
  /** Where the hub is asked for what it has. */
  path: string;
  kind: Drafts<T>;
  /** The drafts of this kind that the hub does not have. */
  waiting: readonly Draft<T>[];
  send: (id: string) => void;
  empty: () => T;
  /** Rises when records are merged into this one or separated: what is shown is asked again. */
  records?: number;
}) {
  const { owner } = useOutbox();
  const { answer, problem, refresh } = useAnswer<Answer>(path, { patientId: patient.id });
  const [open, setOpen] = useState<Open<T>>();
  const [changed, setChanged] = useState(false);
  const [cannotKeep, setCannotKeep] = useState(false);
  const date = open?.date;
  const id = date && draftId(owner, patient.id, date);
  const draft = waiting.find((one) => one.id === id);
  // A change is not yet among the waiting ones for a moment, and must not read as saved then.
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (draft) setWriting(false);
  }, [draft]);

  // What is on this device is newer than what the hub has.
  const unread = !open?.loaded && (answer !== undefined || problem !== undefined);
  useEffect(() => {
    if (!unread) return;
    let stale = false;
    const day = date ?? answer?.today ?? todayInIndia(new Date());
    const saved = answer?.today === day ? answer.mine : undefined;
    void kind
      .refresh(device, draftId(owner, patient.id, day), saved)
      .catch(() => undefined)
      .then((kept) => {
        if (stale) return;
        const loaded = answer !== undefined;
        setOpen((now) => ({ date: day, value: kept ?? saved ?? now?.value ?? empty(), loaded }));
      });
    return () => void (stale = true);
  }, [unread, date, answer, owner, patient.id, kind, empty]);

  // Saved after a pause, and on the way out. The outbox's rounds catch the rest.
  const unsent = draft?.status === 'waiting' ? JSON.stringify(draft.text) : undefined;
  useEffect(() => {
    if (!id || unsent === undefined) return;
    const timer = setTimeout(() => send(id), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [id, unsent, send]);
  const leaving = useRef<() => void>(undefined);
  useEffect(() => {
    leaving.current = id ? () => send(id) : undefined;
  }, [id, send]);
  useEffect(() => () => leaving.current?.(), []);

  // The hub has answered since this was opened without it.
  const had = useRef(false);
  const missed = open !== undefined && !open.loaded;
  useEffect(() => {
    if (had.current && !draft && missed) refresh();
    had.current = draft !== undefined;
  }, [draft, missed, refresh]);

  const merged = useRef(records);
  useEffect(() => {
    if (merged.current === records) return;
    merged.current = records;
    refresh();
  }, [records, refresh]);

  // The answer that was found out of date, until a newer one replaces what is on screen.
  const outdated = useRef<Answer>(undefined);
  useEffect(() => {
    if (!outdated.current || !answer || answer === outdated.current) return;
    outdated.current = undefined;
    // What was typed since stays, and clashes on saving if it must.
    if (draft || writing) return;
    setOpen((now) => now && (answer.today === now.date ? { ...now, value: answer.mine } : now));
  }, [answer, draft, writing]);

  function change(value: T) {
    if (!open) return;
    setOpen({ ...open, value });
    setChanged(true);
    setWriting(true);
    const about = { patientId: patient.id, patientName: patient.fullName, date: open.date };
    kind.type(device, owner, about, open.value, value).then(
      () => setCannotKeep(false),
      () => setCannotKeep(true),
    );
  }

  return {
    open,
    answer,
    problem,
    refresh,
    /** The hub holds something else than is on screen: show what it holds. */
    reload() {
      outdated.current = answer;
      refresh();
    },
    draft,
    /** How far what was changed on this screen has got. */
    progress: draft || writing ? ('saving' as const) : changed ? ('saved' as const) : undefined,
    cannotKeep,
    change,
    /** Sends now what is waiting. */
    flush: () => void (id && send(id)),
    /** A clash has been settled: this is what stands. */
    choose(value: T) {
      setOpen((now) => now && { ...now, value });
      if (id) send(id);
    },
  };
}
