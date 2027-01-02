/**
 * Photos of paper on a patient's record. Taking, straightening and checking a photo happen on the
 * device; it then waits in the outbox until the hub has it.
 */
import type {
  PageReading,
  PaperPage,
  PaperPages,
  PatientSummary,
  ReaderState,
  UsedPage,
} from '@clinickel/contracts';
import { findPage, newId, todayInIndia, type Colour, type Corners } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, Dialog, useToast } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { ApiError, post } from '../../auth/api.ts';
import { useOutbox } from '../../device/outbox.ts';
import { isPageEntry } from '../../device/store.ts';
import { useAnswer } from '../useAnswer.ts';
import { CaptureReview, type Capture } from './CaptureReview.tsx';
import { jpegAddress, pixelsOf } from './picture.ts';
import { Review } from './Review.tsx';
import { asReview, startReview, type ReviewState } from './reviewState.ts';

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
  patientId,
  page,
  reader,
  onChanged,
  onUsed,
}: {
  patientId: string;
  page: PaperPage;
  reader: ReaderState;
  onChanged: () => void;
  onUsed: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical.paper;
  const check = words.check;
  const toast = useToast();
  const { notes, scripts } = useOutbox();
  const [image, setImage] = useState<string>();
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState<string>();
  // Kept while the record is open, so that closing the screen loses nothing.
  const [review, setReview] = useState<ReviewState>();
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notAdded, setNotAdded] = useState<string>();
  const [left, setLeft] = useState<string[]>([]);
  // One key for one request, so that sending it again after a lost answer adds nothing twice.
  const sending = useRef<{ body: string; key: string }>(undefined);
  const name = [formatDate(locale, page.date), page.doctor].filter(Boolean).join(', ');
  const { reading, review: done } = page;
  // Changes to today's visit still on this device would clash with what is added here.
  const unsent = [...notes, ...scripts].some(
    (draft) => draft.patientId === patientId && draft.date === todayInIndia(new Date()),
  );

  /** The picture, asked for once. */
  async function picture() {
    setFailed(undefined);
    if (image) return true;
    try {
      setImage((await post<{ image: string }>('/api/paper/page', { id: page.id })).image);
      return true;
    } catch {
      setFailed(words.cannotShow);
      return false;
    }
  }

  async function open() {
    if (shown) return setShown(false);
    if (await picture()) setShown(true);
  }

  async function startChecking(read: Extract<PageReading, { status: 'read' }>) {
    if (!(await picture())) return;
    setNotAdded(undefined);
    setReview(
      (now) => now ?? startReview(read.draft, read.matches, check.followUpLine, read.learnt),
    );
    setReviewing(true);
  }

  async function add(state: ReviewState) {
    const request = { id: page.id, review: asReview(state) };
    const body = JSON.stringify(request);
    if (sending.current?.body !== body) sending.current = { body, key: newId() };
    setSaving(true);
    setNotAdded(undefined);
    try {
      const { result } = await post<{ result: UsedPage }>(
        '/api/paper/use',
        request,
        sending.current.key,
      );
      setLeft(result.alreadyThere);
      setReviewing(false);
      toast.show({ tone: 'success', title: check.added });
      onChanged();
      onUsed();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'internal';
      setNotAdded(
        code === 'unreachable'
          ? check.addUnreachable
          : code === 'conflict'
            ? check.addConflict
            : check.addFailed,
      );
      if (code === 'conflict') onChanged();
    } finally {
      setSaving(false);
    }
  }

  async function setAside() {
    setFailed(undefined);
    try {
      await post('/api/paper/set-aside', { id: page.id });
      onChanged();
    } catch {
      setFailed(check.asideFailed);
    }
  }

  return (
    <li className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="ck-user-text font-medium">{name}</span>
        <Button
          aria-label={words[shown ? 'hideNamed' : 'showNamed'](name)}
          onClick={() => void open()}
        >
          {shown ? words.hide : words.show}
        </Button>
      </div>
      {page.sharpness === 'blurred' && <p className="text-warning">{words.keptBlurred}</p>}
      {page.glare === 'found' && <p className="text-warning">{words.keptGlare}</p>}
      {failed && (
        <p role="alert" className="text-danger">
          {failed}
        </p>
      )}
      {shown && image && (
        <img
          src={jpegAddress(image)}
          alt={words.pageOf(name)}
          width={page.width}
          height={page.height}
          className="h-auto max-w-full rounded-md border border-border"
        />
      )}
      {done && (
        <p className={done.outcome === 'used' ? 'text-muted' : 'text-warning'}>
          {check[done.outcome](formatDate(locale, done.date), done.doctor ?? check.someone)}
        </p>
      )}
      {left.length > 0 && (
        <p role="status" className="ck-user-text text-warning">
          {check.alreadyThere(left.join(', '))}
        </p>
      )}
      {!done && (
        <>
          {reading.status === 'read' ? (
            <Button aria-label={check.openNamed(name)} onClick={() => void startChecking(reading)}>
              {check.open}
            </Button>
          ) : (
            <Reading page={page} name={name} reader={reader} onAsked={onChanged} />
          )}
          <ConfirmDialog
            title={check.asideTitle}
            description={check.asideText}
            confirmLabel={check.aside}
            trigger={
              <Button variant="quiet" aria-label={check.asideNamed(name)}>
                {check.aside}
              </Button>
            }
            onConfirm={() => void setAside()}
          />
        </>
      )}
      <Dialog title={check.title} wide open={reviewing && !done} onOpenChange={setReviewing}>
        {reading.status === 'read' && review && image && (
          <Review
            draft={reading.draft}
            demonstration={reading.demonstration}
            matches={reading.matches}
            databaseSearched={reading.databaseSearched}
            image={image}
            page={{ name, width: page.width, height: page.height }}
            state={review}
            onChange={setReview}
            saving={saving}
            failure={notAdded}
            unsent={unsent}
            onAdd={() => void add(review)}
          />
        )}
      </Dialog>
    </li>
  );
}

export function PaperSection({
  patient,
  onUsed,
}: {
  patient: PatientSummary;
  /** Something read from paper is now in today's note and prescription. */
  onUsed: () => void;
}) {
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
            <SavedPage
              key={page.id}
              patientId={patient.id}
              page={page}
              reader={answer.reader}
              onChanged={refresh}
              onUsed={onUsed}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
