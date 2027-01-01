/**
 * Registering a patient, or changing their details. Before a new record is made, the hub is asked
 * who is already on the number. With the hub out of reach the entry is kept on the device and sent
 * later under the same key, so it cannot register the person twice.
 */
import {
  mobileNumber,
  PATIENT_LANGUAGES,
  SEXES,
  type PatientMatch,
  type PatientSummary,
} from '@clinickel/contracts';
import { todayInIndia } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField, useToast } from '@clinickel/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { useRepeatableKey } from '../auth/useRepeatablePost.ts';
import { useOutbox } from '../device/outbox.ts';
import { device, isPatientEntry, type PatientEntry } from '../device/store.ts';
import { patientHref } from '../shell/routes.ts';
import { detailsOf, readForm, typedFrom, type Typed, type Wrong } from './details.ts';
import { PatientList } from './PatientList.tsx';
import { useAnswer } from './useAnswer.ts';

interface Existing {
  family: PatientSummary[];
  matches: PatientMatch[];
}

export function PatientForm({
  patient,
  start,
  onDone,
  onPicked,
}: {
  /** The record being changed; none to register a new one. */
  patient?: PatientSummary;
  start?: { phone?: string; fullName?: string };
  onDone: () => void;
  /** Takes the new or matched record instead of opening its page. */
  onPicked?: (patientId: string) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const toast = useToast();
  const today = todayInIndia(new Date());
  // The record as the form opened, even if the page behind reads it again.
  const [seen] = useState(patient);
  const [typed, setTyped] = useState<Typed>(() =>
    typedFrom(seen, { ...start, preferredLanguage: locale }, today),
  );
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [matches, setMatches] = useState<PatientSummary[]>([]);
  const keys = useRepeatableKey();
  // The same ID for the same details, so that a repeat is the same request.
  const newIds = useRepeatableKey();
  const outbox = useOutbox();
  // Unset until the device's own copies have been read.
  const [kept, setKept] = useState<PatientSummary[]>();

  const number = mobileNumber.safeParse(typed.phone);
  const family = useAnswer<{ patients: PatientSummary[] }>(
    '/api/patients/search',
    !patient && number.success ? { search: number.data } : undefined,
  );
  const away = family.problem === 'unreachable';
  const { owner } = outbox;
  useEffect(() => {
    if (!away) return;
    void device
      .recent(owner)
      .then((records) => setKept(records.map((record) => record.summary)))
      .catch(() => setKept([]));
  }, [away, owner]);
  // Who is on the number is listed above the button, so a press waits until the list is in place:
  // one that arrived during a tap would move the button and lose it.
  const looking = !patient && number.success && !family.answer && (away ? !kept : !family.problem);

  const set = (changes: Partial<Typed>) => {
    setTyped((now) => ({ ...now, ...changes }));
    setWrong([]);
    setError(undefined);
    setMatches([]);
  };

  /** Keeps what was typed to send later. False when this browser cannot. */
  async function queue(path: PatientEntry['path'], body: PatientEntry['body'], key: string) {
    if (!(await outbox.add({ path, body, key }))) return false;
    keys.done();
    toast.show({ tone: 'success', title: t.device.queued, description: t.device.queuedHelp });
    onDone();
    return true;
  }

  /** Sends now, or keeps the entry if the hub cannot be reached. */
  async function deliver<Answer>(path: PatientEntry['path'], body: PatientEntry['body']) {
    const key = keys.keyFor(path, body);
    try {
      const answer = await post<Answer>(path, body, key, owner.staffId);
      keys.done();
      return answer;
    } catch (thrown) {
      const lost = thrown instanceof ApiError && thrown.code === 'unreachable';
      if (lost && (await queue(path, body, key))) return undefined;
      throw thrown;
    }
  }

  async function save(separateFrom: string[]) {
    const read = readForm(typed, today, seen);
    if ('wrong' in read) return setWrong(read.wrong);
    const { details } = read;
    setPending(true);
    setError(undefined);
    try {
      if (seen) {
        const path = '/api/patients/update';
        const body = { patientId: seen.id, ...details, seen: detailsOf(seen) };
        // An earlier edit still waiting must reach the hub first.
        const behind = outbox.entries
          .filter(isPatientEntry)
          .some((entry) => entry.status === 'waiting' && entry.body.patientId === seen.id);
        if (behind && (await queue(path, body, keys.keyFor(path, body)))) return;
        if (await deliver(path, body)) {
          toast.show({ tone: 'success', title: words.saved });
          onDone();
        }
        return;
      }
      const path = '/api/patients/register';
      const newPatientId = newIds.keyFor(path, details);
      const body = { ...details, notDuplicates: separateFrom, newPatientId };
      let found: Existing;
      try {
        found = await post<Existing>('/api/patients/existing', details);
      } catch (thrown) {
        const lost = thrown instanceof ApiError && thrown.code === 'unreachable';
        if (lost && (await queue(path, body, keys.keyFor(path, body)))) return;
        throw thrown;
      }
      const likely = found.matches
        .filter((match) => match.strength === 'likely')
        .map((match) => match.patient);
      if (likely.some((one) => !separateFrom.includes(one.id))) {
        setMatches(likely);
        return;
      }
      const answer = await deliver<{ result: { patientId: string } }>(path, body);
      if (!answer) return;
      toast.show({ tone: 'success', title: words.registered });
      onDone();
      if (onPicked) onPicked(answer.result.patientId);
      else window.location.hash = patientHref(answer.result.patientId);
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict' && patient
            ? words.changed
            : t.access.failed,
      );
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending && !looking) void save([]);
  }

  const choose = onPicked
    ? (one: PatientSummary) => (
        <Button
          aria-label={t.appointments.chooseNamed(one.fullName)}
          onClick={() => onPicked(one.id)}
        >
          {t.appointments.choose}
        </Button>
      )
    : undefined;
  const problem = (field: Wrong, text: string) => (wrong.includes(field) ? text : undefined);
  const onNumber =
    family.answer?.patients ??
    (away && !patient && number.success
      ? (kept?.filter((one) => one.phone === number.data) ?? [])
      : []);

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={words.phone}
        hint={words.phoneHelp}
        error={problem('phone', t.access.badPhone)}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        required
        value={typed.phone}
        onChange={(event) => set({ phone: event.target.value })}
      />
      {onNumber.length > 0 && matches.length === 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">{words.onThisNumber}</h3>
          <PatientList label={words.onThisNumber} patients={onNumber} onOpen={onDone}>
            {choose}
          </PatientList>
        </section>
      )}
      <TextField
        label={words.name}
        error={problem('fullName', words.badName)}
        autoComplete="off"
        required
        maxLength={120}
        value={typed.fullName}
        onChange={(event) => set({ fullName: event.target.value })}
      />
      <SelectField
        label={words.sex}
        error={problem('sex', words.badSex)}
        placeholder={words.chooseSex}
        required
        options={SEXES.map((value) => ({ value, label: words.sexes[value] }))}
        value={typed.sex}
        onChange={(event) => set({ sex: event.target.value })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={words.age}
          hint={words.ageHelp}
          error={problem('age', words.badAge)}
          inputMode="numeric"
          autoComplete="off"
          value={typed.age}
          onChange={(event) => set({ age: event.target.value.trim(), dateOfBirth: '' })}
        />
        <TextField
          label={words.dateOfBirth}
          error={problem('dateOfBirth', words.badDate)}
          type="date"
          max={today}
          value={typed.dateOfBirth}
          onChange={(event) => set({ dateOfBirth: event.target.value, age: '' })}
        />
      </div>
      <SelectField
        label={words.language}
        options={Object.entries(PATIENT_LANGUAGES).map(([value, label]) => ({ value, label }))}
        value={typed.preferredLanguage}
        onChange={(event) => set({ preferredLanguage: event.target.value })}
      />

      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {matches.length > 0 ? (
        <section role="alert" className="flex flex-col gap-2">
          <h3 className="font-medium text-warning">{words.mayExist}</h3>
          <p>{words.mayExistHelp}</p>
          <PatientList label={words.mayExist} patients={matches} onOpen={onDone}>
            {choose}
          </PatientList>
          <Button disabled={pending} onClick={() => void save(matches.map((one) => one.id))}>
            {words.registerAnyway}
          </Button>
        </section>
      ) : (
        <Button type="submit" variant="primary" pending={pending || looking}>
          {patient ? words.save : words.register}
        </Button>
      )}
    </form>
  );
}
