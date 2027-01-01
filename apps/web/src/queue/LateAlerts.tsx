/**
 * Telling patients that a doctor is late, and what became of each message. Only the clinic server
 * sends: with it out of reach the list stays as it was and nothing can be sent.
 */
import type { DelayRecipient, Delays, DelaySession } from '@clinickel/contracts';
import { DELAY_MINUTES } from '@clinickel/core';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField } from '@clinickel/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useAnswer } from '../patients/useAnswer.ts';

const EVERY_MS = 10_000;

interface Told {
  result: { queued: number; toPhone: number };
}

function TellDialog({
  branchId,
  staffId,
  doctor,
  date,
  session,
  current,
  sent,
}: {
  branchId: string;
  staffId: string;
  doctor: string;
  date: string;
  session: DelaySession;
  current: boolean;
  sent: (told: Told) => void;
}) {
  const words = useI18n().t.late;
  const send = useRepeatablePost();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(session.told?.minutes || 30);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const late = (session.told?.minutes ?? 0) > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      const body = { branchId, staffId, date, session: session.starts, minutes };
      sent(await send<Told>('/api/queue/tell-delay', body));
      setOpen(false);
    } catch (thrown) {
      const unreachable = thrown instanceof ApiError && thrown.code === 'unreachable';
      setProblem(unreachable ? words.unreachable : words.notSent);
    }
    setBusy(false);
  }

  return (
    <Dialog
      title={words.tellFor(doctor)}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setProblem(undefined);
      }}
      trigger={
        <Button aria-label={words.tellFor(doctor)} disabled={!current}>
          {words.tell}
        </Button>
      }
    >
      <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
        <p>{words.expected(session.booked, session.waiting)}</p>
        <SelectField
          label={words.minutes}
          value={String(minutes)}
          onChange={(event) => setMinutes(Number(event.target.value))}
          options={DELAY_MINUTES.filter((value) => value > 0 || late).map((value) => ({
            value: String(value),
            label: value === 0 ? words.onTime : words.minutesLate(value),
          }))}
        />
        <p className="text-muted">{words.who}</p>
        {problem && <p role="alert">{problem}</p>}
        <Button type="submit" variant="primary" pending={busy}>
          {words.send}
        </Button>
      </form>
    </Dialog>
  );
}

function Recipient({ one }: { one: DelayRecipient }) {
  const words = useI18n().t.late;
  const toPhone = one.why === 'no_consent' || one.why === 'expired';
  return (
    <li className="flex flex-col rounded-lg border border-border px-3 py-2">
      <p>
        <span className="ck-user-text font-medium">{one.name}</span>{' '}
        <span className="font-mono text-muted">
          {one.appointmentTime ?? (one.number === null ? '' : words.token(one.number))}
        </span>
      </p>
      <a className="font-mono underline" href={`tel:${one.phone}`}>
        {one.phone}
      </a>
      <p className={toPhone ? 'text-warning' : 'text-muted'}>
        {words.status[one.why ?? (one.status === 'sent' ? 'sent' : 'queued')]}
      </p>
    </li>
  );
}

function Session({
  session,
  ...about
}: {
  branchId: string;
  staffId: string;
  doctor: string;
  date: string;
  session: DelaySession;
  current: boolean;
  sent: (told: Told) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.late;
  const { starts, ends, told, recipients } = session;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p>
            <span className="ck-user-text font-medium">{about.doctor}</span>{' '}
            <span className="text-muted">
              {starts && ends ? words.session(starts, ends) : words.noSession}
            </span>
          </p>
          <p className="text-muted">{words.expected(session.booked, session.waiting)}</p>
        </div>
        <TellDialog session={session} {...about} />
      </div>
      {session.seemsLate && <p className="text-warning">{words.seemsLate}</p>}
      {told && <p>{words.told(told.minutes, formatDateTime(locale, new Date(told.at)))}</p>}
      {recipients.some((one) => one.status === 'queued') && (
        <p className="text-warning">{words.waitingToSend}</p>
      )}
      {recipients.length > 0 && (
        <details>
          <summary className="min-h-control cursor-pointer">
            {words.list(recipients.length)}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {recipients.map((one) => (
              <Recipient key={one.id} one={one} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function LateAlerts({ branchId, filter }: { branchId: string; filter: string }) {
  const words = useI18n().t.late;
  const { answer, problem, refresh } = useAnswer<Delays>('/api/queue/delays', { branchId });
  const [done, setDone] = useState<Told['result']>();

  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(ask, EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Opens by itself when there is something to act on, and never closes by itself.
  const [open, setOpen] = useState(false);
  const attention = (answer?.doctors ?? []).some(
    (doctor) =>
      (!filter || doctor.staffId === filter) &&
      doctor.sessions.some(
        (session) => session.seemsLate || session.recipients.some((one) => one.status === 'queued'),
      ),
  );
  useEffect(() => {
    if (attention) setOpen(true);
  }, [attention]);

  const doctors = (answer?.doctors ?? []).filter((one) => !filter || one.staffId === filter);
  // A copy that only follows the hub sends nothing.
  if (!answer?.issuedHere || doctors.length === 0) return null;
  const sessions = doctors.flatMap((doctor) =>
    doctor.sessions.map((session) => ({ doctor, session })),
  );
  return (
    <section aria-label={words.title} className="rounded-lg border border-border px-3 py-2">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="min-h-control cursor-pointer text-heading">{words.title}</summary>
        <div className="mt-2 flex flex-col gap-4">
          {problem && <p className="text-warning">{words.offline}</p>}
          {done && <p role="status">{words.done(done.queued, done.toPhone)}</p>}
          {sessions.map(({ doctor, session }) => (
            <Session
              key={`${doctor.staffId}-${session.starts ?? ''}`}
              branchId={branchId}
              staffId={doctor.staffId}
              doctor={doctor.name}
              date={answer.date}
              session={session}
              current={problem === undefined}
              sent={(told) => {
                setDone(told.result);
                refresh();
              }}
            />
          ))}
        </div>
      </details>
    </section>
  );
}
