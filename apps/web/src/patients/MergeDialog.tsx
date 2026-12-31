/** Two records side by side, and which of them to keep. */
import type { PatientSearchResult, PatientSummary } from '@clinickel/contracts';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, RadioGroup, TextField, useToast } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { patientHref } from '../shell/routes.ts';
import { summaryLine } from './describe.ts';
import { useAnswer } from './useAnswer.ts';

function Confirm({
  here,
  other,
  onDone,
}: {
  here: PatientSummary;
  other: PatientSummary;
  onDone: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const toast = useToast();
  const [keepId, setKeepId] = useState(here.id);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const send = useRepeatablePost();

  async function merge() {
    const duplicateId = keepId === here.id ? other.id : here.id;
    setPending(true);
    setError(undefined);
    try {
      await send('/api/patients/merge', { keepId, duplicateId });
      toast.show({ tone: 'success', title: words.mergedDone });
      onDone();
      window.location.hash = patientHref(keepId);
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict'
            ? words.changed
            : t.access.failed,
      );
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <p>{words.mergeHelp}</p>
      <RadioGroup
        legend={words.keep}
        value={keepId}
        onChange={setKeepId}
        options={[here, other].map((patient) => ({
          value: patient.id,
          label: [
            patient.id === here.id ? words.thisRecord : words.otherRecord,
            patient.fullName,
            summaryLine(locale, t, patient),
            words.registeredOn(formatDateTime(locale, new Date(patient.registeredAt))),
          ].join(' · '),
        }))}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button variant="primary" disabled={pending} onClick={() => void merge()}>
        {words.confirmMerge}
      </Button>
    </div>
  );
}

/** For a suggested duplicate. */
export function CompareDialog({
  here,
  other,
  onMerged,
}: {
  here: PatientSummary;
  other: PatientSummary;
  onMerged: () => void;
}) {
  const words = useI18n().t.patients;
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={words.mergeTitle}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button>{words.compare(other.fullName)}</Button>}
    >
      <Confirm
        here={here}
        other={other}
        onDone={() => {
          setOpen(false);
          onMerged();
        }}
      />
    </Dialog>
  );
}

/** For a duplicate that was not suggested, such as a name written in another script. */
function Find({ here, onDone }: { here: PatientSummary; onDone: () => void }) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [other, setOther] = useState<PatientSummary>();
  const { answer, problem, refresh } = useAnswer<PatientSearchResult>(
    '/api/patients/search',
    search.length >= 2 ? { search } : undefined,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() === search) refresh();
    else setSearch(text.trim());
  }

  if (other) return <Confirm here={here} other={other} onDone={onDone} />;
  const found = answer?.patients.filter((patient) => patient.id !== here.id);
  return (
    <div className="flex flex-col gap-3">
      <form role="search" className="flex flex-col gap-2" onSubmit={submit}>
        <TextField
          label={words.searchLabel}
          hint={words.searchHelp}
          type="search"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit">{words.search}</Button>
      </form>
      {problem && (
        <p role="alert" className="text-danger">
          {problem === 'unreachable' ? t.access.unreachable : words.loadFailed}
        </p>
      )}
      {found?.length === 0 && <p className="text-muted">{words.none}</p>}
      {found?.map((patient) => (
        <Button
          key={patient.id}
          className="h-auto flex-col items-start py-2 text-left"
          onClick={() => setOther(patient)}
        >
          <span className="ck-user-text">{patient.fullName}</span>
          <span className="text-muted">{summaryLine(locale, t, patient)}</span>
        </Button>
      ))}
    </div>
  );
}

export function MergeOtherDialog({
  here,
  onMerged,
}: {
  here: PatientSummary;
  onMerged: () => void;
}) {
  const words = useI18n().t.patients;
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={words.mergeTitle}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button className="self-start">{words.mergeOther}</Button>}
    >
      <Find
        here={here}
        onDone={() => {
          setOpen(false);
          onMerged();
        }}
      />
    </Dialog>
  );
}
