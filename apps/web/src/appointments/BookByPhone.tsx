/**
 * For someone on the line: find them by number or name, see what they already have, and give them
 * a time. Booking needs the hub, which alone knows what is taken, so nothing is queued.
 */
import type {
  PatientAppointments,
  PatientSearchResult,
  PatientSummary,
} from '@clinickel/contracts';
import { PATIENT_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { allows } from '../patients/allows.ts';
import { summaryLine } from '../patients/describe.ts';
import { PatientForm } from '../patients/PatientForm.tsx';
import { PatientList } from '../patients/PatientList.tsx';
import { useAnswer } from '../patients/useAnswer.ts';
import { useSave } from '../setup/useSave.ts';
import { AppointmentRow } from './AppointmentRow.tsx';
import { doctorName, type Book } from './book.ts';
import { firstChoice, SlotPicker, type Choice } from './SlotPicker.tsx';
import { useFresh } from './useFresh.ts';

function FindCaller({
  roles,
  onPicked,
}: {
  roles: readonly StaffRole[];
  onPicked: (patientId: string) => void;
}) {
  const { t } = useI18n();
  const words = t.appointments;
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [registering, setRegistering] = useState(false);
  const { answer, problem, refresh } = useAnswer<PatientSearchResult>(
    '/api/patients/search',
    search.length >= 2 ? { search } : undefined,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() === search) refresh();
    else setSearch(text.trim());
  }

  const pick = (patientId: string) => {
    setRegistering(false);
    onPicked(patientId);
  };
  const choose = (patient: PatientSummary) => (
    <Button aria-label={words.chooseNamed(patient.fullName)} onClick={() => pick(patient.id)}>
      {words.choose}
    </Button>
  );

  return (
    <div className="flex flex-col gap-3">
      <form role="search" className="flex flex-col gap-2" onSubmit={submit}>
        <TextField
          label={words.caller}
          hint={words.callerHelp}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary">
            {t.patients.search}
          </Button>
          {allows(roles, PATIENT_PERMISSIONS.register) && (
            <Dialog
              title={t.patients.register}
              open={registering}
              onOpenChange={setRegistering}
              trigger={<Button>{t.patients.register}</Button>}
            >
              <PatientForm
                start={/^[\d\s+-]*$/.test(search) ? { phone: search } : { fullName: search }}
                onDone={() => setRegistering(false)}
                onPicked={pick}
              />
            </Dialog>
          )}
        </div>
      </form>
      {problem && (
        <p role="alert" className="text-warning">
          {problem === 'unreachable' ? words.needsHub : t.patients.loadFailed}
        </p>
      )}
      {answer &&
        (answer.patients.length === 0 ? (
          <p role="status" className="text-muted">
            {t.patients.none}
          </p>
        ) : (
          <>
            <PatientList label={t.patients.results} patients={answer.patients}>
              {choose}
            </PatientList>
            {answer.more && <p className="text-muted">{t.patients.more}</p>}
          </>
        ))}
    </div>
  );
}

function ForCaller({
  book,
  patientId,
  onBack,
}: {
  book: Book;
  patientId: string;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const words = t.appointments;
  const { answer, problem, refresh } = useFresh<PatientAppointments>(
    book.version,
    '/api/appointments/patient',
    { patientId },
  );
  const [choice, setChoice] = useState<Choice>(() => firstChoice(book));
  const [channel, setChannel] = useState<'phone' | 'desk'>('phone');
  const [done, setDone] = useState<string>();
  const { pending, error, save, clear } = useSave(book.changed);

  if (!answer) {
    return (
      <div className="flex flex-col items-start gap-2">
        {problem && (
          <p role="alert" className="text-warning">
            {problem === 'unreachable' ? words.needsHub : t.patients.loadFailed}
          </p>
        )}
        {problem && <Button onClick={refresh}>{words.retry}</Button>}
        <Button variant="quiet" onClick={onBack}>
          {words.anotherCaller}
        </Button>
      </div>
    );
  }
  const { patient, upcoming } = answer;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice.time) return;
    const { date, time, staffId } = choice;
    const body = { patientId: patient.id, ...choice, channel };
    if (!(await save('/api/appointments/book', body))) return book.changed();
    setDone(
      words.booked(patient.fullName, doctorName(book, staffId), formatDate(locale, date), time),
    );
    setChoice({ ...choice, time: '' });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="ck-user-text text-heading">{patient.fullName}</h2>
          <p className="text-muted">{summaryLine(locale, t, patient)}</p>
        </div>
        <Button onClick={onBack}>{words.anotherCaller}</Button>
      </div>
      {done && (
        <p role="status" className="ck-user-text font-medium">
          {done}
        </p>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">{words.upcoming}</h3>
        {upcoming.length === 0 ? (
          <p className="text-muted">{words.noUpcoming}</p>
        ) : (
          <ul aria-label={words.upcoming} className="flex flex-col gap-2">
            {upcoming.map((one) => (
              <AppointmentRow key={one.id} book={book} appointment={one} withDay />
            ))}
          </ul>
        )}
      </section>
      <form
        aria-label={words.newAppointment}
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
        onSubmit={(event) => void submit(event)}
      >
        <h3 className="font-medium">{words.newAppointment}</h3>
        <SlotPicker
          book={book}
          choice={choice}
          onChange={(next) => {
            clear();
            setDone(undefined);
            setChoice(next);
          }}
        />
        <SelectField
          label={words.channel}
          value={channel}
          onChange={(event) => setChannel(event.target.value as 'phone' | 'desk')}
          options={[
            { value: 'phone', label: words.channels.phone },
            { value: 'desk', label: words.channels.desk },
          ]}
        />
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {!choice.time && <p className="text-muted">{words.chooseTime}</p>}
        <Button
          type="submit"
          variant="primary"
          className="self-start"
          pending={pending}
          disabled={!choice.time}
        >
          {words.book}
        </Button>
      </form>
    </div>
  );
}

export function BookByPhone({ book, roles }: { book: Book; roles: readonly StaffRole[] }) {
  const [patientId, setPatientId] = useState<string>();
  return patientId ? (
    <ForCaller
      key={patientId}
      book={book}
      patientId={patientId}
      onBack={() => setPatientId(undefined)}
    />
  ) : (
    <FindCaller roles={roles} onPicked={setPatientId} />
  );
}
