/** A patient's certificates and referral letters: issuing, printing and cancelling them. */
import {
  CERTIFICATE_KINDS,
  MAX_CANCEL_REASON,
  type Certificate,
  type CertificateKind,
  type Certificates,
  type ClinicSetup,
  type PatientSummary,
} from '@clinickel/contracts';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { get } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { useSite } from '../queue/useSite.ts';
import { certificateHref, publicAddress } from '../visit/links.ts';
import { CertificateForm } from './CertificateForm.tsx';
import { useCertificatePrinter } from './CertificateSheet.tsx';

const nothing = {};
const getSetup = (path: string) => get<ClinicSetup>(path);

function Cancel({ one, label, onDone }: { one: Certificate; label: string; onDone: () => void }) {
  const words = useI18n().t.certificates;
  const send = useRepeatablePost();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState(false);

  async function cancel() {
    setFailed(false);
    try {
      await send('/api/certificates/cancel', { certificateId: one.id, reason });
      setOpen(false);
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <Dialog
      title={words.cancelTitle}
      description={words.cancelHelp}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="quiet" aria-label={label}>
          {words.cancel}
        </Button>
      }
    >
      <TextField
        label={words.cancelReason}
        required
        maxLength={MAX_CANCEL_REASON}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {failed && (
        <p role="alert" className="text-danger">
          {words.cancelFailed}
        </p>
      )}
      <Button variant="danger" disabled={reason.trim().length < 2} onClick={() => void cancel()}>
        {words.cancel}
      </Button>
    </Dialog>
  );
}

export function CertificatesSection({ patient }: { patient: PatientSummary }) {
  const { locale, t } = useI18n();
  const words = t.certificates;
  const { answer, problem, refresh } = useAnswer<Certificates>('/api/certificates/read', {
    patientId: patient.id,
  });
  const site = useSite();
  // The logo is decoration, not part of the record, so today's is used.
  const setup = useAnswer(
    '/api/identity/setup',
    answer?.certificates.length ? nothing : undefined,
    getSetup,
  );
  const { print, sheet } = useCertificatePrinter(setup.answer?.letterhead?.logo ?? null, (one) =>
    site && site.url !== null
      ? publicAddress(site.url, certificateHref(site.clinicId, one.code))
      : undefined,
  );
  const [writing, setWriting] = useState<CertificateKind>();
  const day = (date: string) => formatDate(locale, date);

  const summary = ({ content }: Certificate) => {
    switch (content.kind) {
      case 'medical':
        return words.restSummary(day(content.restFrom), day(content.restTo));
      case 'fitness':
        return words.fitSummary(content.purpose, day(content.fitFrom));
      case 'referral':
        return words.referralSummary(content.to);
    }
  };

  return (
    <section aria-label={words.title} className="flex flex-col gap-3">
      <h2 className="text-heading">{words.title}</h2>
      {!answer && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {answer && (
        <>
          {writing ? (
            <CertificateForm
              key={writing}
              kind={writing}
              patient={patient}
              today={answer.today}
              onIssued={() => {
                setWriting(undefined);
                refresh();
              }}
              onDiscard={() => setWriting(undefined)}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {CERTIFICATE_KINDS.map((kind) => (
                <Button key={kind} onClick={() => setWriting(kind)}>
                  {words.newNamed[kind]}
                </Button>
              ))}
            </div>
          )}
          {answer.certificates.length === 0 && <p className="text-muted">{words.none}</p>}
          {site?.url === null && answer.certificates.length > 0 && (
            <p className="text-muted">{words.noAddress}</p>
          )}
          <ul aria-label={words.title} className="flex flex-col gap-3">
            {answer.certificates.map((one) => {
              const kind = words.kinds[one.content.kind];
              return (
                <li key={one.id} className="flex flex-col items-start gap-1">
                  <p className="font-medium">
                    {kind}
                    {one.content.kind === 'referral' && one.content.urgent && (
                      <span className="text-danger"> · {words.urgentMark}</span>
                    )}
                  </p>
                  <p className="text-muted">{`${day(one.date)} · ${one.sheet.doctor.name}`}</p>
                  <p className="ck-user-text">{summary(one)}</p>
                  {one.cancelled ? (
                    <p className="ck-user-text text-danger">
                      {words.cancelled(
                        formatDateTime(locale, new Date(one.cancelled.at)),
                        one.cancelled.reason,
                      )}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        aria-label={words.printNamed(kind, day(one.date))}
                        // Not before it is known whether the paper can carry its code.
                        disabled={!site}
                        onClick={() => print(one)}
                      >
                        {words.print}
                      </Button>
                      <Cancel
                        one={one}
                        label={words.cancelNamed(kind, day(one.date))}
                        onDone={refresh}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {sheet}
    </section>
  );
}
