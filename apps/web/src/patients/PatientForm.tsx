/**
 * Registering a patient, or changing their details. Before a new record is made, the hub is asked
 * who is already on the number. Nothing is kept on the device: with the hub out of reach the typed
 * details stay in the form, and sending them again cannot register the person twice.
 */
import {
  mobileNumber,
  PATIENT_LANGUAGES,
  SEXES,
  type PatientMatch,
  type PatientSummary,
} from '@clinickel/contracts';
import { newId, todayInIndia } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField, useToast } from '@clinickel/ui';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { patientHref } from '../shell/routes.ts';
import { readForm, typedFrom, type Typed, type Wrong } from './details.ts';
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
}: {
  /** The record being changed; none to register a new one. */
  patient?: PatientSummary;
  start?: { phone?: string; fullName?: string };
  onDone: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const toast = useToast();
  const today = todayInIndia(new Date());
  const [typed, setTyped] = useState<Typed>(() =>
    typedFrom(patient, { ...start, preferredLanguage: locale }, today),
  );
  const [wrong, setWrong] = useState<Wrong[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [matches, setMatches] = useState<PatientSummary[]>([]);
  // The same details sent again carry the same key.
  const sent = useRef({ body: '', key: '' });

  const number = mobileNumber.safeParse(typed.phone);
  const family = useAnswer<{ patients: PatientSummary[] }>(
    '/api/patients/search',
    !patient && number.success ? { search: number.data } : undefined,
  );

  const set = (changes: Partial<Typed>) => {
    setTyped((now) => ({ ...now, ...changes }));
    setWrong([]);
    setError(undefined);
    setMatches([]);
  };

  async function send(path: string, body: object) {
    const text = JSON.stringify(body);
    if (sent.current.body !== text) sent.current = { body: text, key: newId() };
    return post<{ result: { patientId: string } | null }>(path, body, sent.current.key);
  }

  async function save(separateFrom: string[]) {
    const read = readForm(typed, today, patient);
    if ('wrong' in read) return setWrong(read.wrong);
    const { details } = read;
    setPending(true);
    setError(undefined);
    try {
      if (patient) {
        await send('/api/patients/update', { patientId: patient.id, ...details });
        toast.show({ tone: 'success', title: words.saved });
        onDone();
        return;
      }
      const found = await post<Existing>('/api/patients/existing', details);
      const likely = found.matches
        .filter((match) => match.strength === 'likely')
        .map((match) => match.patient);
      if (likely.some((one) => !separateFrom.includes(one.id))) {
        setMatches(likely);
      } else {
        const { result } = await send('/api/patients/register', {
          ...details,
          notDuplicates: separateFrom,
        });
        toast.show({ tone: 'success', title: words.registered });
        onDone();
        if (result) window.location.hash = patientHref(result.patientId);
        return;
      }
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
    if (!pending) void save([]);
  }

  const problem = (field: Wrong, text: string) => (wrong.includes(field) ? text : undefined);
  const onNumber = family.answer?.patients ?? [];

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
          <PatientList label={words.onThisNumber} patients={onNumber} onOpen={onDone} />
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
          <PatientList label={words.mayExist} patients={matches} onOpen={onDone} />
          <Button disabled={pending} onClick={() => void save(matches.map((one) => one.id))}>
            {words.registerAnyway}
          </Button>
        </section>
      ) : (
        <Button type="submit" variant="primary" disabled={pending}>
          {patient ? words.save : words.register}
        </Button>
      )}
    </form>
  );
}
