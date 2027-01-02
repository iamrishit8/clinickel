/**
 * Photos of paper on a patient's record. Taking, straightening and checking a photo happen on the
 * device; it then waits in the outbox until the hub has it.
 */
import type { PaperPage, PaperPages, PatientSummary, ReaderState } from '@clinickel/contracts';
import { findPage, newId, todayInIndia, type Colour, type Corners } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, useToast } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { post } from '../../auth/api.ts';
import { useOutbox } from '../../device/outbox.ts';
import { isPageEntry } from '../../device/store.ts';
import { useAnswer } from '../useAnswer.ts';
import { CaptureReview, type Capture } from './CaptureReview.tsx';
import { jpegAddress, pixelsOf } from './picture.ts';
import { ReadingDraft } from './ReadingDraft.tsx';

/** How often the answer is asked for while a page waits to be read. */
const WAIT_MS = 3000;

interface Taken {
  /** A new one for each photo, so that nothing carries over from the last. */
  id: string;
  photo: Colour;
  found: Corners | undefined;
}

function Reading({
  page,
  name,
  reader,
  onAsked,
}: {
  page: PaperPage;
  name: string;
  reader: ReaderState;
  onAsked: () => void;
}) {
  const { t } = useI18n();
  const words = t.clinical.paper;
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const { reading } = page;

  async function ask() {
    setAsking(true);
    setFailed(false);
    try {
      await post('/api/paper/read', { id: page.id });
      onAsked();
    } catch {
      setFailed(true);
    } finally {
      setAsking(false);
    }
  }

  if (reading.status === 'read') {
    return (
      <ReadingDraft
        draft={reading.draft}
        demonstration={reading.demonstration}
        matches={reading.matches}
        databaseSearched={reading.databaseSearched}
      />
    );
  }
  return (
    <>
      {reading.status === 'waiting' && <p role="status">{words.waitingRead}</p>}
      {reading.status === 'failed' && (
        <p className="text-warning">{words.failedRead[reading.why]}</p>
      )}
      {reading.status !== 'waiting' && reader !== 'not_set_up' && (
        <Button aria-label={words.readNamed(name)} pending={asking} onClick={() => void ask()}>
          {reading.status === 'failed' ? words.readAgain : words.read}
        </Button>
      )}
      {failed && (
        <p role="alert" className="text-danger">
          {words.cannotAsk}
        </p>
      )}
    </>
  );
}

function SavedPage({
  page,
  reader,
  onAsked,
}: {
  page: PaperPage;
  reader: ReaderState;
  onAsked: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical.paper;
  const [image, setImage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const name = [formatDate(locale, page.date), page.doctor].filter(Boolean).join(', ');

  async function open() {
    if (image) return setImage(undefined);
    setFailed(false);
    try {
      setImage((await post<{ image: string }>('/api/paper/page', { id: page.id })).image);
    } catch {
      setFailed(true);
    }
  }

  return (
    <li className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="ck-user-text font-medium">{name}</span>
        <Button
          aria-label={words[image ? 'hideNamed' : 'showNamed'](name)}
          onClick={() => void open()}
        >
          {image ? words.hide : words.show}
        </Button>
      </div>
      {page.sharpness === 'blurred' && <p className="text-warning">{words.keptBlurred}</p>}
      {page.glare === 'found' && <p className="text-warning">{words.keptGlare}</p>}
      {failed && <p className="text-danger">{words.cannotShow}</p>}
      {image && (
        <img
          src={jpegAddress(image)}
          alt={words.pageOf(name)}
          width={page.width}
          height={page.height}
          className="h-auto max-w-full rounded-md border border-border"
        />
      )}
      <Reading page={page} name={name} reader={reader} onAsked={onAsked} />
    </li>
  );
}

export function PaperSection({ patient }: { patient: PatientSummary }) {
  const { t } = useI18n();
  const words = t.clinical.paper;
  const toast = useToast();
  const { add, entries, sent } = useOutbox();
  const { answer, problem, refresh } = useAnswer<PaperPages>('/api/paper/list', {
    patientId: patient.id,
  });
  const file = useRef<HTMLInputElement>(null);
  const [taken, setTaken] = useState<Taken>();
  const [opening, setOpening] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [saving, setSaving] = useState(false);

  // Asked again once something waiting has reached the hub.
  useEffect(() => {
    if (sent > 0) refresh();
  }, [sent, refresh]);

  // Looked for again while any page waits to be read.
  const reading = answer?.pages.some((page) => page.reading.status === 'waiting');
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(refresh, WAIT_MS);
    return () => clearInterval(timer);
  }, [reading, refresh]);

  const waiting = entries.filter(isPageEntry).filter((one) => one.body.patientId === patient.id);

  async function open(chosen: File) {
    setUnreadable(false);
    setOpening(true);
    try {
      const photo = await pixelsOf(chosen);
      setTaken({ id: newId(), photo, found: findPage(photo) });
    } catch {
      setUnreadable(true);
    } finally {
      setOpening(false);
    }
  }

  async function keep(capture: Capture) {
    setSaving(true);
    const kept = await add({
      path: '/api/paper/keep',
      key: newId(),
      label: patient.fullName,
      body: { patientId: patient.id, date: todayInIndia(new Date()), ...capture },
    });
    setSaving(false);
    if (!kept) return toast.show({ tone: 'danger', title: words.notKept });
    setTaken(undefined);
    toast.show({ tone: 'success', title: words.kept });
  }

  const take = () => file.current?.click();

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <p className="text-muted">{words.help}</p>
      {/* The device's own camera, which needs no connection. A computer offers its files. */}
      <input
        ref={file}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label={words.choose}
        onChange={(event) => {
          const [chosen] = event.target.files ?? [];
          // Cleared, so that the same file chosen again is still noticed.
          event.target.value = '';
          if (chosen) void open(chosen);
        }}
      />
      <Button className="self-start" pending={opening} onClick={take}>
        {words.take}
      </Button>
      {unreadable && (
        <p role="alert" className="text-danger">
          {words.unreadable}
        </p>
      )}
      <Dialog
        title={words.review}
        open={taken !== undefined}
        onOpenChange={(next) => !next && setTaken(undefined)}
      >
        {taken && (
          <CaptureReview
            key={taken.id}
            photo={taken.photo}
            found={taken.found}
            saving={saving}
            onKeep={(capture) => void keep(capture)}
            onRetake={take}
          />
        )}
      </Dialog>
      {waiting.length > 0 && (
        <ul aria-label={words.waiting} className="flex flex-col gap-2">
          {waiting.map((entry) => (
            <li key={entry.key} className="flex flex-col items-start gap-1">
              <p className="text-warning">
                {entry.status === 'refused' ? words.refused : words.waiting}
              </p>
              <img
                src={jpegAddress(entry.body.image)}
                alt={words.waitingPage}
                className="max-h-48 max-w-full rounded-md border border-border"
              />
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="text-warning">{words.unchecked}</p>}
      {answer && answer.pages.length > 0 && (
        <p className="text-muted">
          {answer.reader === 'not_set_up' ? words.notSetUp : words.readHelp}
        </p>
      )}
      {answer && answer.pages.length > 0 && (
        <ul aria-label={words.saved} className="flex flex-col gap-2">
          {answer.pages.map((page) => (
            <SavedPage key={page.id} page={page} reader={answer.reader} onAsked={refresh} />
          ))}
        </ul>
      )}
    </section>
  );
}
