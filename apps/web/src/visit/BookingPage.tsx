/**
 * Booking a visit: a doctor and time, a code to the patient's number, then who it is for. Nothing
 * is queued on the phone: without the server's answer there is no booking, and the page says so.
 */
import type { VisitBranch, VisitClinic, VisitSlots } from '@clinickel/contracts';
import { momentInIndia, NOTICE_VERSION } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { visitHref } from './links.ts';
import { keepVisit, visitsHere } from './mine.ts';
import { bookedFor, NO_DETAILS, PatientDetails, type Details } from './PatientDetails.tsx';
import { ProvePhone, type Proved } from './ProvePhone.tsx';
import { Waiting } from './Waiting.tsx';

function Booking({ clinicId, branch }: { clinicId: string; branch: VisitBranch }) {
  const { locale, t } = useI18n();
  const words = t.visit;
  const [chosenDoctor, setDoctor] = useState('');
  const staffId = chosenDoctor || (branch.doctors[0]?.staffId ?? '');
  const slots = useAnswer<VisitSlots>('/api/public/slots', {
    clinicId,
    branchId: branch.id,
    staffId,
  });
  const [chosenDate, setDate] = useState('');
  const [time, setTime] = useState('');
  const [proved, setProved] = useState<Proved>();
  const [details, setDetails] = useState<Details>(NO_DETAILS);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const send = useRepeatablePost();
  const days = slots.answer?.days ?? [];
  const day = days.find((one) => one.date === chosenDate) ?? days[0];
  const picked = day?.times.includes(time) ? time : '';

  async function book(event: FormEvent) {
    event.preventDefault();
    const who = bookedFor(details);
    if (!who || !proved || !day || !picked) {
      setError(words.incomplete);
      return;
    }
    setError(undefined);
    setPending(true);
    try {
      const { result } = await send<{ result: { appointmentId: string } }>('/api/public/book', {
        clinicId,
        ...proved,
        branchId: branch.id,
        staffId,
        date: day.date,
        time: picked,
        ...who,
        language: locale,
        noticeLanguage: locale,
        noticeVersion: NOTICE_VERSION,
      });
      const visitId = result.appointmentId;
      keepVisit({ clinicId, visitId, date: day.date }, momentInIndia(new Date()).date);
      window.location.hash = visitHref(clinicId, visitId);
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      if (code === 'unauthenticated') setProved(undefined);
      if (code === 'conflict') slots.refresh();
      setError(
        code === 'unreachable'
          ? words.notBooked
          : code === 'conflict'
            ? words.taken
            : code === 'unauthenticated'
              ? words.proveAgain
              : words.failed,
      );
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {branch.doctors.length > 1 && (
        <SelectField
          label={words.doctor}
          value={staffId}
          onChange={(event) => setDoctor(event.target.value)}
          options={branch.doctors.map((one) => ({ value: one.staffId, label: one.name }))}
        />
      )}
      {branch.doctors.length === 1 && (
        <p className="ck-user-text">{words.withDoctor(branch.doctors[0]?.name ?? '')}</p>
      )}
      {!slots.answer && <Waiting problem={slots.problem} retry={slots.refresh} />}
      {slots.answer && !day && <p>{words.noTimes}</p>}
      {day && (
        <>
          <SelectField
            label={words.date}
            value={day.date}
            onChange={(event) => setDate(event.target.value)}
            options={days.map((one) => ({ value: one.date, label: formatDate(locale, one.date) }))}
          />
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 font-medium">{words.time}</legend>
            {day.times.map((one) => (
              <Button
                key={one}
                variant={one === picked ? 'primary' : 'secondary'}
                aria-pressed={one === picked}
                onClick={() => setTime(one)}
              >
                {one}
              </Button>
            ))}
          </fieldset>
          {!proved && <ProvePhone clinicId={clinicId} proved={setProved} />}
          {proved && (
            <form className="flex flex-col gap-3" onSubmit={(event) => void book(event)}>
              <PatientDetails
                details={details}
                change={(more) => setDetails((now) => ({ ...now, ...more }))}
              />
              {error && (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" pending={pending}>
                {words.book}
              </Button>
            </form>
          )}
          {!proved && error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function BookingPage({
  clinicId,
  branchId,
}: {
  clinicId: string;
  branchId?: string | undefined;
}) {
  const { locale, t } = useI18n();
  const words = t.visit;
  const { answer, problem, refresh } = useAnswer<VisitClinic>('/api/public/clinic', { clinicId });
  const [chosen, setBranch] = useState(branchId ?? '');
  if (!answer) return <Waiting problem={problem} retry={refresh} />;

  const open = answer.branches.filter((one) => one.doctors.length > 0);
  const branch = open.find((one) => one.id === chosen) ?? open[0];
  const mine = visitsHere(clinicId, momentInIndia(new Date()).date);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="ck-user-text text-title">{answer.name}</h1>
        <p className="text-heading">{words.bookTitle}</p>
      </div>
      {mine.length > 0 && (
        <section aria-label={words.yours}>
          <h2 className="font-medium">{words.yours}</h2>
          <ul>
            {mine.map((one) => (
              <li key={one.visitId}>
                <a className="underline" href={visitHref(clinicId, one.visitId)}>
                  {words.yourBooking(formatDate(locale, one.date))}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open.length > 1 && branch && (
        <SelectField
          label={words.branch}
          value={branch.id}
          onChange={(event) => setBranch(event.target.value)}
          options={open.map((one) => ({ value: one.id, label: one.name }))}
        />
      )}
      {branch ? (
        <>
          <p className="ck-user-text text-muted">
            {[branch.name, branch.address, branch.city].join(', ')}
          </p>
          <Booking key={branch.id} clinicId={clinicId} branch={branch} />
        </>
      ) : (
        <p>{words.noOnline}</p>
      )}
      <p className="text-muted">{words.atDesk}</p>
    </div>
  );
}
