/**
 * The one page a doctor reads before seeing a patient. Read from the hub and not stored on the
 * device: until it has answered, nothing here says what a patient is or is not allergic to.
 */
import {
  MAX_CLINICAL_NAME,
  MAX_CLINICAL_NOTE,
  type ClinicalEntry,
  type ClinicalSummary as Summary,
  type EndedClinicalEntry,
  type EndReason,
  type ListedKind,
  type PatientSummary,
} from '@clinickel/contracts';
import { CLINICAL_PERMISSIONS as may, todayInIndia, type StaffRole } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, Dialog, TextField, useToast, type DataState } from '@clinickel/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { allows } from './allows.ts';
import { useAnswer } from './useAnswer.ts';
import { NoteLines } from './NoteLines.tsx';

/** The clinic's date on which something was saved. */
const dayOf = (at: string) => todayInIndia(new Date(at));

/** When, and by whom where that is still known. */
const signed = (date: string, name: string | null) => (name ? `${date}, ${name}` : date);

/** Sends one change and says what became of it. */
function useChange(onSaved: () => void) {
  const { t } = useI18n();
  const words = t.clinical;
  const send = useRepeatablePost();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function change(path: string, body: object) {
    if (pending) return false;
    setPending(true);
    setError(undefined);
    try {
      await send(path, body);
      toast.show({ tone: 'success', title: words.saved });
      onSaved();
      return true;
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      const message =
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict'
            ? words.changed
            : t.access.failed;
      setError(message);
      // Someone else got there first: show what stands now.
      if (code === 'conflict') onSaved();
      return false;
    } finally {
      setPending(false);
    }
  }
  return { change, pending, error, clear: () => setError(undefined) };
}

const Problem = ({ children }: { children: string | undefined }) =>
  children && (
    <p role="alert" className="text-danger">
      {children}
    </p>
  );

function AddForm({
  kind,
  patientId,
  onSaved,
  onDone,
}: {
  kind: ListedKind;
  patientId: string;
  onSaved: () => void;
  onDone: () => void;
}) {
  const words = useI18n().t.clinical;
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const { change, pending, error, clear } = useChange(onSaved);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) return setMissing(true);
    if (await change('/api/clinical/add', { patientId, kind, name, note })) onDone();
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)} noValidate>
      <TextField
        label={words.kinds[kind].name}
        autoComplete="off"
        required
        maxLength={MAX_CLINICAL_NAME}
        value={name}
        {...(missing && { error: words.needName })}
        onChange={(event) => {
          setName(event.target.value);
          setMissing(false);
          clear();
        }}
      />
      <TextField
        label={words.kinds[kind].note}
        autoComplete="off"
        maxLength={MAX_CLINICAL_NOTE}
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          clear();
        }}
      />
      <Problem>{error}</Problem>
      <Button type="submit" variant="primary" disabled={pending}>
        {words.save}
      </Button>
    </form>
  );
}

function AddDialog(props: { kind: ListedKind; patientId: string; onSaved: () => void }) {
  const words = useI18n().t.clinical;
  const [open, setOpen] = useState(false);
  const label = words.kinds[props.kind].add;
  return (
    <Dialog
      title={label}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button className="self-start">{label}</Button>}
    >
      <AddForm {...props} onDone={() => setOpen(false)} />
    </Dialog>
  );
}

function EndDialog({
  kind,
  entry,
  onSaved,
}: {
  kind: ListedKind;
  entry: ClinicalEntry;
  onSaved: () => void;
}) {
  const words = useI18n().t.clinical;
  const [open, setOpen] = useState(false);
  const { change, pending, error, clear } = useChange(onSaved);
  const title = words.takeOffNamed(entry.name);

  async function end(reason: EndReason) {
    if (await change('/api/clinical/end', { entryId: entry.id, reason })) setOpen(false);
  }

  return (
    <Dialog
      title={title}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        clear();
      }}
      trigger={
        <Button variant="quiet" aria-label={title}>
          {words.takeOff}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p>{words.takeOffHelp}</p>
        <Button disabled={pending} onClick={() => void end('stopped')}>
          {words.kinds[kind].stopped}
        </Button>
        <Button disabled={pending} onClick={() => void end('mistake')}>
          {words.mistake}
        </Button>
        <Problem>{error}</Problem>
      </div>
    </Dialog>
  );
}

function Entries({
  kind,
  entries,
  write,
  onSaved,
}: {
  kind: ListedKind;
  entries: ClinicalEntry[];
  write: boolean;
  onSaved: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  return (
    <ul aria-label={words.kinds[kind].title} className="flex flex-col gap-2">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
        >
          <span className="flex min-w-0 flex-col">
            <span className="ck-user-text font-medium">{entry.name}</span>
            {entry.note && <span className="ck-user-text">{entry.note}</span>}
            <span className="ck-user-text text-muted">
              {signed(formatDate(locale, dayOf(entry.recordedAt)), entry.recordedBy)}
            </span>
          </span>
          {write && <EndDialog kind={kind} entry={entry} onSaved={onSaved} />}
        </li>
      ))}
    </ul>
  );
}

function Allergies({
  allergies,
  patientId,
  write,
  onSaved,
}: {
  allergies: Summary['allergies'];
  patientId: string;
  write: boolean;
  onSaved: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  const { state, entries, asked } = allergies;
  const none = useChange(onSaved);
  const tone = {
    listed: 'border-danger',
    not_recorded: 'border-warning',
    none_known: 'border-border',
  }[state];
  return (
    <section
      aria-label={words.kinds.allergy.title}
      className={`flex flex-col gap-2 rounded-lg border-2 ${tone} p-3`}
    >
      <h3 className="font-medium">{words.kinds.allergy.title}</h3>
      {state === 'listed' && (
        <Entries kind="allergy" entries={entries} write={write} onSaved={onSaved} />
      )}
      {state === 'not_recorded' && <p className="text-warning">{words.allergyNotRecorded}</p>}
      {state === 'none_known' && asked && (
        <p>
          {words.noneKnown}{' '}
          <span className="text-muted">
            {signed(formatDate(locale, dayOf(asked.at)), asked.by)}
          </span>
        </p>
      )}
      {write && (
        <div className="flex flex-wrap gap-2">
          <AddDialog kind="allergy" patientId={patientId} onSaved={onSaved} />
          {state === 'not_recorded' && (
            <Button
              disabled={none.pending}
              onClick={() =>
                void none.change('/api/clinical/add', { patientId, kind: 'no_known_allergies' })
              }
            >
              {words.sayNoneKnown}
            </Button>
          )}
        </div>
      )}
      <Problem>{none.error}</Problem>
    </section>
  );
}

function Ended({ entries, label }: { entries: EndedClinicalEntry[]; label: string }) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  return (
    <details>
      <summary className="min-h-control cursor-pointer content-center underline">{label}</summary>
      <ul aria-label={label} className="flex flex-col gap-2">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-lg border border-border bg-surface px-3 py-2">
            <p className="ck-user-text">
              {words.kinds[entry.kind].title}: {entry.name}
            </p>
            <p className="ck-user-text text-muted">
              {[
                entry.reason === 'mistake' ? words.mistake : words.kinds[entry.kind].stopped,
                signed(formatDate(locale, dayOf(entry.endedAt)), entry.endedBy),
              ].join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Read from signed prescriptions, so there is nothing here to take off. */
function Prescribed({ medicines }: { medicines: Summary['prescribed'] }) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-muted">{words.prescribed}</p>
      <ul aria-label={words.prescribed} className="flex flex-col gap-2">
        {medicines.map((one, index) => (
          <li
            key={`${one.name} ${String(index)}`}
            className="flex flex-col rounded-lg border border-border bg-surface px-3 py-2"
          >
            <span className="ck-user-text font-medium">{one.name}</span>
            <span className="ck-user-text text-muted">
              {[
                signed(formatDate(locale, one.date), one.doctor),
                one.until && words.until(formatDate(locale, one.until)),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClinicalSummary({
  patient,
  roles,
  signings,
  onChanged,
}: {
  patient: PatientSummary;
  roles: readonly StaffRole[];
  /** Rises when a prescription is signed on this page. */
  signings: number;
  /** Called after something on the record was added or taken off. */
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical;
  const { answer, problem, refresh } = useAnswer<Summary>('/api/clinical/summary', {
    patientId: patient.id,
  });
  useEffect(() => {
    if (signings > 0) refresh();
  }, [signings, refresh]);
  const write = allows(roles, may.writeNotes);
  const changed = () => {
    refresh();
    onChanged();
  };
  const state: DataState<Summary> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? {
          status: 'error',
          title: words.loadFailed,
          ...(problem === 'unreachable' && { description: words.unchecked }),
        }
      : { status: 'loading' };

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <DataView
        state={state}
        isEmpty={() => false}
        empty={{ title: words.title }}
        onRetry={refresh}
      >
        {({
          allergies,
          medicines,
          prescribed,
          conditions,
          ended,
          lastVisit,
          visits,
          lastNote,
          handwritingOn,
        }) => (
          <div className="flex flex-col gap-3">
            <Allergies
              allergies={allergies}
              patientId={patient.id}
              write={write}
              onSaved={changed}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  ['medicine', medicines],
                  ['condition', conditions],
                ] as const
              ).map(([kind, entries]) => (
                <section key={kind} className="flex min-w-0 flex-col gap-2">
                  <h3 className="font-medium">{words.kinds[kind].title}</h3>
                  {entries.length > 0 ? (
                    <Entries kind={kind} entries={entries} write={write} onSaved={changed} />
                  ) : (
                    !(kind === 'medicine' && prescribed.length > 0) && (
                      <p className="text-muted">{words.nothingListed}</p>
                    )
                  )}
                  {kind === 'medicine' && prescribed.length > 0 && (
                    <Prescribed medicines={prescribed} />
                  )}
                  {write && <AddDialog kind={kind} patientId={patient.id} onSaved={changed} />}
                </section>
              ))}
            </div>
            <section className="flex flex-col gap-1">
              <h3 className="font-medium">{words.lastVisit}</h3>
              {lastVisit ? (
                <p className="ck-user-text">
                  {[
                    formatDate(locale, lastVisit.date),
                    lastVisit.doctor,
                    lastVisit.branch,
                    words.visits(visits),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : (
                <p className="text-muted">{words.noVisit}</p>
              )}
              {lastNote && (
                <div className="flex flex-col gap-1">
                  <p className="ck-user-text font-medium">
                    {signed(words.lastNote(formatDate(locale, lastNote.date)), lastNote.doctor)}
                  </p>
                  <NoteLines text={lastNote.text} />
                </div>
              )}
              {handwritingOn && <p>{words.handwritten(formatDate(locale, handwritingOn))}</p>}
              <p className="text-muted">{words.visitLimits}</p>
            </section>
            {ended.length > 0 && <Ended entries={ended} label={words.ended} />}
          </div>
        )}
      </DataView>
    </section>
  );
}
