/**
 * One booking or token, asked again every few seconds. With the server out of reach the token
 * stays on screen, dated, and nothing that moves with the queue is shown.
 */
import type { VisitStatus } from '@clinickel/contracts';
import { formatDate, formatTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { useEffect, useState } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';
import { bookingHref } from './links.ts';
import { Waiting } from './Waiting.tsx';

const EVERY_MS = 15_000;

function Token({ visit, fresh }: { visit: VisitStatus; fresh: boolean }) {
  const words = useI18n().t.visit;
  const waits = useI18n().t.tokens.wait;
  const { token } = visit;
  if (!token) return null;
  // Only a current copy says who is next and how long it may be.
  const live = fresh && !visit.behind;
  const waiting = token.ahead !== null;
  return (
    <section aria-label={words.yourToken} className="flex flex-col gap-2">
      <p className="text-muted">{words.yourToken}</p>
      <p className="font-mono text-display">{token.number}</p>
      <p className="text-heading">{words.statuses[token.status]}</p>
      {live && waiting && token.ahead !== null && (
        <>
          <p>{words.ahead(token.ahead)}</p>
          {token.nowSeeing !== null && <p>{words.nowSeeing(token.nowSeeing)}</p>}
          {token.wait?.state === 'expected' && (
            <p className="font-medium">{waits.range(token.wait.from, token.wait.to)}</p>
          )}
          {token.wait && token.wait.state !== 'expected' && (
            <p className="text-muted">{waits.none[token.wait.state]}</p>
          )}
          <p className="text-muted">{words.orderMayChange}</p>
        </>
      )}
    </section>
  );
}

export function StatusPage({ clinicId, visitId }: { clinicId: string; visitId: string }) {
  const { locale, t } = useI18n();
  const words = t.visit;
  const { answer, problem, refresh } = useAnswer<VisitStatus>('/api/public/status', {
    clinicId,
    visitId,
  });
  // Held until an answer arrives, so that the warning does not blink at each attempt.
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (problem) setStale(true);
  }, [problem]);
  useEffect(() => {
    if (answer) setStale(false);
  }, [answer]);

  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener('visibilitychange', ask);
    window.addEventListener('online', ask);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
      window.removeEventListener('online', ask);
    };
  }, [refresh]);

  if (!answer) return <Waiting problem={problem} retry={refresh} />;
  const asOf = answer.asOf ? formatTime(locale, new Date(answer.asOf)) : undefined;
  const old = stale || problem !== undefined;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="ck-user-text text-title">{answer.clinicName}</h1>
      <p className="ck-user-text">
        {[answer.branch.name, words.withDoctor(answer.doctor)].join(' · ')}
      </p>
      <p className="font-medium">
        {formatDate(locale, answer.date)}
        {answer.time && <span className="font-mono"> {answer.time}</span>}
      </p>
      {old && asOf && (
        <p role="status" className="text-warning">
          {words.stale(asOf)}
        </p>
      )}
      {!old && answer.behind && (
        <p role="status" className="text-warning">
          {asOf ? words.behind(asOf) : words.behindUnknown}
        </p>
      )}
      {answer.state === 'token' ? (
        <Token visit={answer} fresh={!old} />
      ) : (
        <>
          <h2 className="text-heading">{words.states[answer.state]}</h2>
          {answer.state === 'booked' && <p>{words.bookedHint}</p>}
        </>
      )}
      <p>
        <a className="underline" href={`tel:${answer.branch.phone}`}>
          {words.call(answer.branch.phone)}
        </a>
      </p>
      {answer.state !== 'booked' && answer.state !== 'token' && (
        <a className="underline" href={bookingHref(clinicId, answer.branch.id)}>
          {words.bookAnother}
        </a>
      )}
    </div>
  );
}
