/** What the code on a printed certificate opens: whether this clinic issued it, and its facts. */
import type { CertificateCheck } from '@clinickel/contracts';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useCallback, useState } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';

export function CertificatePage({ clinicId, code }: { clinicId: string; code: string }) {
  const { locale, t } = useI18n();
  const words = t.visit.certificate;
  const [missing, setMissing] = useState(false);
  const send = useCallback(async (path: string, body: unknown) => {
    try {
      const answer = await post<CertificateCheck>(path, body);
      setMissing(false);
      return answer;
    } catch (thrown) {
      setMissing(thrown instanceof ApiError && thrown.code === 'not_found');
      throw thrown;
    }
  }, []);
  const { answer, problem, refresh } = useAnswer<CertificateCheck>(
    '/api/public/certificate',
    { clinicId, code },
    send,
  );
  const day = (date: string) => formatDate(locale, date);

  const facts = answer && [
    [words.kind, words.kinds[answer.kind]],
    [words.clinic, answer.clinicName],
    [words.doctor, answer.doctor],
    [words.registration, answer.registrationNumber],
    [words.patient, answer.patientName],
    [words.issued, day(answer.date)],
    ...(answer.restFrom && answer.restTo
      ? [[words.rest, words.period(day(answer.restFrom), day(answer.restTo))]]
      : []),
    ...(answer.purpose ? [[words.fit, answer.purpose]] : []),
    ...(answer.fitFrom ? [[words.fitFrom, day(answer.fitFrom)]] : []),
  ];

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-title">{words.title}</h1>
      {!answer && !problem && <p>{t.visit.loading}</p>}
      {!answer && problem && (
        <>
          <p role="alert">
            {missing
              ? words.notFound
              : problem === 'unreachable'
                ? t.visit.unreachable
                : t.visit.notFound}
          </p>
          <Button className="self-start" onClick={refresh}>
            {t.visit.retry}
          </Button>
        </>
      )}
      {answer && (
        <>
          {answer.cancelledOn ? (
            <p role="alert" className="text-heading text-danger">
              {words.cancelled(day(answer.cancelledOn))}
            </p>
          ) : (
            <p className="text-heading">{words.valid}</p>
          )}
          {answer.behind && (
            <p className="text-warning">
              {answer.asOf
                ? words.behind(formatDateTime(locale, new Date(answer.asOf)))
                : words.behindUnknown}
            </p>
          )}
          <dl className="flex flex-col gap-2">
            {facts?.map(([name, value]) => (
              <div key={name}>
                <dt className="text-muted">{name}</dt>
                <dd className="ck-user-text font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <p>{words.compare}</p>
        </>
      )}
    </section>
  );
}
