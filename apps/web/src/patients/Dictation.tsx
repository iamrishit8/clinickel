/**
 * Dictating the note. What is heard is a draft: the doctor reads it, says where each part goes and
 * adds it, and only then is it in the note. With no connection the recording waits on the device.
 */
import {
  MAX_NOTE_SECTION,
  NOTE_SECTIONS,
  type DictationState,
  type NoteSection,
  type NoteText,
} from '@clinickel/contracts';
import { splitDictation, todayInIndia, type DictatedPart } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextArea } from '@clinickel/ui';
import { liveQuery } from 'dexie';
import { useCallback, useEffect, useState } from 'react';
import { SpokenMedicines } from './SpokenMedicines.tsx';
import { clipsOf, discardClips, keepClip, writeOut } from '../device/clips.ts';
import { useOutbox } from '../device/outbox.ts';
import { device, type Clip } from '../device/store.ts';
import { useAnswer } from './useAnswer.ts';
import { useRecorder } from './useRecorder.ts';

const TRY_EVERY_MS = 15_000;

/** The parts as one text again, as they stand after correcting. */
const wordsOf = (parts: DictatedPart[]) =>
  parts
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join('\n');

function Heard({
  text,
  note,
  findable,
  onEdit,
  onAdd,
}: {
  text: string;
  note: NoteText;
  /** Medicines can be picked out of the words. */
  findable: boolean;
  onEdit: (words: string) => void;
  onAdd: (next: NoteText) => void;
}) {
  const words = useI18n().t.clinical;
  const [parts, setParts] = useState<DictatedPart[]>(() => splitDictation(text));
  const [tooLong, setTooLong] = useState(false);
  function change(index: number, part: DictatedPart) {
    const next = parts.map((one, at) => (at === index ? part : one));
    setParts(next);
    onEdit(wordsOf(next));
  }
  const filled = parts.filter((part) => part.text.trim() !== '');

  function add() {
    const next = { ...note };
    for (const { section, text: said } of filled) {
      if (section) next[section] = [next[section], said.trim()].filter(Boolean).join('\n');
    }
    if (NOTE_SECTIONS.some((section) => next[section].length > MAX_NOTE_SECTION)) {
      return setTooLong(true);
    }
    onAdd(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">{words.dictation.check}</p>
      <p className="text-muted">
        {findable ? words.dictation.alsoNote : words.dictation.wordsOnly}
      </p>
      {parts.map((part, index) => (
        <div key={index} className="flex flex-col gap-1">
          <TextArea
            label={words.dictation.part(String(index + 1))}
            rows={2}
            value={part.text}
            onChange={(event) => change(index, { ...part, text: event.target.value })}
          />
          <SelectField
            label={words.dictation.into(String(index + 1))}
            placeholder={words.dictation.choose}
            value={part.section ?? ''}
            options={NOTE_SECTIONS.map((section) => ({
              value: section,
              label: words.sections[section],
            }))}
            onChange={(event) =>
              change(index, { ...part, section: event.target.value as NoteSection })
            }
          />
        </div>
      ))}
      {tooLong && (
        <p role="alert" className="text-danger">
          {words.dictation.tooLong}
        </p>
      )}
      <Button
        variant="primary"
        disabled={filled.length === 0 || filled.some((part) => !part.section)}
        onClick={add}
      >
        {words.dictation.add}
      </Button>
    </div>
  );
}

export function Dictation({
  patientId,
  note,
  onAdd,
  onPrescribed,
}: {
  patientId: string;
  note: NoteText;
  onAdd: (next: NoteText) => void;
  /** Medicines said here have been added to today's prescription. */
  onPrescribed: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical.dictation;
  const { owner } = useOutbox();
  // With the hub away this is unknown, and recording is still offered: the words can wait.
  const { answer } = useAnswer<DictationState>('/api/dictation/state', {});
  const [clips, setClips] = useState<Clip[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [cannotKeep, setCannotKeep] = useState(false);
  // The words as corrected, and those that went into the note while medicines may be wanted.
  const [edited, setEdited] = useState<{ of: string; words: string }>();
  const [inNote, setInNote] = useState<string>();

  useEffect(() => {
    const watched = liveQuery(() => clipsOf(device, owner, patientId)).subscribe({
      next: setClips,
      error: () => setCannotKeep(true),
    });
    return () => watched.unsubscribe();
  }, [owner, patientId]);

  const write = useCallback(() => {
    void writeOut(device, owner, patientId).then(
      (done) => setWaiting(!done),
      () => setCannotKeep(true),
    );
  }, [owner, patientId]);

  const pending = clips.filter((clip) => clip.text === undefined && !clip.refused);
  const refused = clips.some((clip) => clip.refused);
  // On arriving, on each new recording, and again while one is waiting.
  const newest = pending.at(-1)?.seq;
  useEffect(() => {
    if (newest === undefined) return;
    write();
    const timer = setInterval(write, TRY_EVERY_MS);
    window.addEventListener('online', write);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', write);
    };
  }, [newest, write]);

  const recorder = useRecorder((clip) => {
    void keepClip(device, owner, { patientId, ...clip }).then(
      () => setCannotKeep(false),
      () => setCannotKeep(true),
    );
  });

  if (answer?.state === 'not_set_up' && clips.length === 0) return null;

  const text = clips
    .map((clip) => clip.text)
    .filter(Boolean)
    .join(' ');
  const settled = !recorder.recording && clips.length > 0 && pending.length === 0;
  const demonstration =
    answer?.state === 'demonstration' || clips.some((clip) => clip.demonstration);
  const first = clips[0];
  const recordedOn = first && todayInIndia(new Date(first.madeAt));
  const findable = answer?.medicines !== 'not_set_up';
  const current = settled && text ? (edited?.of === text ? edited.words : text) : undefined;
  const spoken = inNote ?? current;
  const discard = () => {
    setWaiting(false);
    void discardClips(device, clips).catch(() => setCannotKeep(true));
  };

  return (
    <section aria-label={words.title} className="flex flex-col items-start gap-2">
      {answer?.state !== 'not_set_up' && (
        <>
          <Button
            onClick={() => {
              if (recorder.recording) return recorder.stop();
              setInNote(undefined);
              recorder.start();
            }}
          >
            {recorder.recording ? words.stop : words.start}
          </Button>
          <p className="text-muted">{words.privacy}</p>
        </>
      )}
      {demonstration && <p className="text-warning">{words.demonstration}</p>}
      {recorder.failed && (
        <p role="alert" className="text-danger">
          {words.noMicrophone}
        </p>
      )}
      {cannotKeep && (
        <p role="alert" className="text-danger">
          {words.unreadable}
        </p>
      )}
      {(recorder.recording || pending.length > 0) && (
        <p role="status" className={waiting && !recorder.recording ? 'text-warning' : 'text-muted'}>
          {recorder.recording ? words.recording : waiting ? words.waiting : words.writing}
        </p>
      )}
      {waiting && pending.length > 0 && <Button onClick={write}>{words.tryNow}</Button>}
      {refused && (
        <p role="alert" className="text-danger">
          {words.refused}
        </p>
      )}
      {settled && recordedOn && recordedOn !== todayInIndia(new Date()) && (
        <p className="text-warning">{words.recordedOn(formatDate(locale, recordedOn))}</p>
      )}
      {settled && text && (
        <div className="w-full">
          <Heard
            key={text}
            text={text}
            note={note}
            findable={findable}
            onEdit={(words) => setEdited({ of: text, words })}
            onAdd={(next) => {
              if (findable) setInNote(current);
              onAdd(next);
              discard();
            }}
          />
        </div>
      )}
      {settled && !text && !refused && <p>{words.nothing}</p>}
      {findable && spoken && (
        <SpokenMedicines
          patientId={patientId}
          text={spoken}
          onAdded={() => {
            setInNote(undefined);
            onPrescribed();
          }}
          onClose={inNote === undefined ? undefined : () => setInNote(undefined)}
        />
      )}
      {!recorder.recording && clips.length > 0 && (
        <Button
          onClick={() => {
            setInNote(undefined);
            discard();
          }}
        >
          {words.discard}
        </Button>
      )}
    </section>
  );
}
