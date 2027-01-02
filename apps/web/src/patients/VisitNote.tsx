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
import { emptyNote } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextArea } from '@clinickel/ui';
import { notes } from '../device/notes.ts';
import { useOutbox } from '../device/outbox.ts';
import { device, type NoteDraft } from '../device/store.ts';
import { Dictation } from './Dictation.tsx';
import { NoteLines } from './NoteLines.tsx';
import { useAnswer } from './useAnswer.ts';
import { useDraft } from './useDraft.ts';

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
            <Button onClick={() => void notes.keepMine(device, draft.id, saved).then(onChosen)}>
              {words.noteKeepMine}
            </Button>
            <Button
              onClick={() => void notes.discard(device, draft.id).then(() => onChosen(saved))}
            >
              {words.noteUseSaved}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function VisitNote({
  patient,
  records,
  onPrescribed,
}: {
  patient: PatientSummary;
  /** How many other records were merged into this one. */
  records: number;
  onPrescribed: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  const { notes: waiting, sendNote } = useOutbox();
  const note = useDraft<NoteText, VisitNotes>({
    patient,
    path: '/api/clinical/notes',
    kind: notes,
    waiting,
    send: sendNote,
    empty: emptyNote,
    records,
  });
  const { open, answer, problem, refresh, draft, progress, cannotKeep } = note;

  function type(section: NoteSection, value: string) {
    if (open) note.change({ ...open.value, [section]: value });
  }

  const status =
    progress === 'saving' ? words.noteSaving : progress === 'saved' ? words.noteSaved : '';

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
          <Dictation
            key={patient.id}
            patientId={patient.id}
            onPrescribed={onPrescribed}
            note={open.value}
            onAdd={(next) => {
              note.change(next);
            }}
          />
          {NOTE_SECTIONS.map((section) => (
            <TextArea
              key={section}
              label={words.sections[section]}
              rows={3}
              maxLength={MAX_NOTE_SECTION}
              value={open.value[section]}
              onChange={(event) => type(section, event.target.value)}
              onBlur={note.flush}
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
          <Clash draft={draft} onChosen={note.choose} />
        ) : (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-danger">{words.noteRefused}</p>
            <Button
              onClick={() => void notes.retry(device, draft.id).then(() => sendNote(draft.id))}
            >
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
