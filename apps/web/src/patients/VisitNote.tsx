/**
 * Today's note, saved as it is typed. Every change goes to the device first and then to the hub
 * (`device/notes.ts`), so there is no save button and nothing to lose.
 */
import {
  MAX_NOTE_SECTION,
  NOTE_SECTIONS,
  type NoteSection,
  type NoteText,
  type PatientSummary,
  type VisitNotes,
} from '@clinickel/contracts';
import { emptyNote, todayInIndia } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextArea } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import {
  discardNote,
  keepMine,
  noteId,
  refreshNote,
  retryNote,
  typeNote,
} from '../device/notes.ts';
import { useOutbox } from '../device/outbox.ts';
import { device, type NoteDraft } from '../device/store.ts';
import { NoteLines } from './NoteLines.tsx';
import { useAnswer } from './useAnswer.ts';

/** Long enough not to send every word, short enough that little is ever waiting. */
const PAUSE_MS = 1500;

interface Open {
  date: string;
  text: NoteText;
  /** What the hub has for this note has been seen. */
  loaded: boolean;
}

/** What was typed and what is saved, side by side in meaning, for the doctor to choose. */
function Clash({ draft, onChosen }: { draft: NoteDraft; onChosen: (text: NoteText) => void }) {
  const words = useI18n().t.clinical;
  const { answer, problem, refresh } = useAnswer<VisitNotes>('/api/clinical/notes', {
    patientId: draft.patientId,
  });
  const saved = answer?.today === draft.date ? answer.mine : undefined;
  const differing = saved && NOTE_SECTIONS.filter((one) => saved[one] !== draft.text[one]);
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg border-2 border-danger p-3">
      <p className="text-danger">{words.noteClash}</p>
      {problem && <Button onClick={refresh}>{words.noteLoadAgain}</Button>}
      {saved && (
        <>
          <p className="font-medium">{words.noteSavedVersion}</p>
          <dl className="flex flex-col gap-1">
            {differing?.map((section) => (
              <div key={section}>
                <dt className="text-muted">{words.sections[section]}</dt>
                <dd className="ck-user-text whitespace-pre-wrap">
                  {saved[section] || words.noteEmpty}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void keepMine(device, draft.id, saved).then(onChosen)}>
              {words.noteKeepMine}
            </Button>
            <Button onClick={() => void discardNote(device, draft.id).then(() => onChosen(saved))}>
              {words.noteUseSaved}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function VisitNote({ patient }: { patient: PatientSummary }) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  const { owner, notes, sendNote } = useOutbox();
  const { answer, problem, refresh } = useAnswer<VisitNotes>('/api/clinical/notes', {
    patientId: patient.id,
  });
  const [open, setOpen] = useState<Open>();
  const [typed, setTyped] = useState(false);
  const [cannotKeep, setCannotKeep] = useState(false);
  const date = open?.date;
  const id = date && noteId(owner, patient.id, date);
  const draft = notes.find((one) => one.id === id);

  // What is on this device is newer than what the hub has.
  const unread = !open?.loaded && (answer !== undefined || problem !== undefined);
  useEffect(() => {
    if (!unread) return;
    let stale = false;
    const day = date ?? answer?.today ?? todayInIndia(new Date());
    const saved = answer?.today === day ? answer.mine : undefined;
    void refreshNote(device, noteId(owner, patient.id, day), saved)
      .catch(() => undefined)
      .then((kept) => {
        if (stale) return;
        const loaded = answer !== undefined;
        setOpen((now) => ({
          date: day,
          text: kept ?? saved ?? now?.text ?? emptyNote(),
          loaded,
        }));
      });
    return () => void (stale = true);
  }, [unread, date, answer, owner, patient.id]);

  // Saved after a pause in typing, and on the way out. The outbox's rounds catch the rest.
  const unsent = draft?.status === 'waiting' ? JSON.stringify(draft.text) : undefined;
  useEffect(() => {
    if (!id || unsent === undefined) return;
    const timer = setTimeout(() => sendNote(id), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [id, unsent, sendNote]);
  const leaving = useRef<() => void>(undefined);
  useEffect(() => {
    leaving.current = id ? () => sendNote(id) : undefined;
  }, [id, sendNote]);
  useEffect(() => () => leaving.current?.(), []);

  // The hub has answered since the note was opened without it.
  const had = useRef(false);
  const missed = open !== undefined && !open.loaded;
  useEffect(() => {
    if (had.current && !draft && missed) refresh();
    had.current = draft !== undefined;
  }, [draft, missed, refresh]);

  function type(section: NoteSection, value: string) {
    if (!open) return;
    const text = { ...open.text, [section]: value };
    setOpen({ ...open, text });
    setTyped(true);
    const about = { patientId: patient.id, patientName: patient.fullName, date: open.date };
    typeNote(device, owner, about, open.text, text).then(
      () => setCannotKeep(false),
      () => setCannotKeep(true),
    );
  }

  const choose = (text: NoteText) => {
    setOpen((now) => now && { ...now, text });
    if (id) sendNote(id);
  };

  const status = !typed && !draft ? '' : draft ? words.noteSaving : words.noteSaved;

  return (
    <section aria-label={words.noteTitle} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.noteTitle}</h2>
      <p className="text-muted">{words.noteUnsigned}</p>
      {open && (
        <>
          {!open.loaded && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-warning">{words.noteNotLoaded}</p>
              <Button onClick={refresh}>{words.noteLoadAgain}</Button>
            </div>
          )}
          {NOTE_SECTIONS.map((section) => (
            <TextArea
              key={section}
              label={words.sections[section]}
              rows={3}
              maxLength={MAX_NOTE_SECTION}
              value={open.text[section]}
              onChange={(event) => type(section, event.target.value)}
              onBlur={() => id && sendNote(id)}
            />
          ))}
        </>
      )}
      {cannotKeep && (
        <p role="alert" className="text-danger">
          {words.noteCannotKeep}
        </p>
      )}
      <p role="status" className={draft?.unreached ? 'text-warning' : 'text-muted'}>
        {draft?.status === 'refused' ? '' : draft?.unreached ? words.noteKept : status}
      </p>
      {draft?.status === 'refused' &&
        (draft.code === 'conflict' ? (
          <Clash draft={draft} onChosen={choose} />
        ) : (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-danger">{words.noteRefused}</p>
            <Button onClick={() => void retryNote(device, draft.id).then(() => sendNote(draft.id))}>
              {words.noteRetry}
            </Button>
          </div>
        ))}
      {answer ? (
        answer.earlier.length > 0 ? (
          <details>
            <summary className="min-h-control cursor-pointer content-center underline">
              {words.earlierNotes}
            </summary>
            <ul aria-label={words.earlierNotes} className="flex flex-col gap-2">
              {answer.earlier.map((one, index) => (
                <li
                  key={`${one.date} ${String(index)}`}
                  className="rounded-lg border border-border bg-surface px-3 py-2"
                >
                  <p className="ck-user-text font-medium">
                    {[formatDate(locale, one.date), one.doctor].filter(Boolean).join(', ')}
                  </p>
                  <NoteLines text={one.text} />
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="text-muted">{words.noNotes}</p>
        )
      ) : (
        problem && <p className="text-warning">{words.notesUnchecked}</p>
      )}
    </section>
  );
}
