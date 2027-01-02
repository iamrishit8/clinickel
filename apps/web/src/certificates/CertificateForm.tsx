/**
 * One certificate or letter being written. Issuing is done by the hub and needs no internet. With
 * the hub away nothing is queued: what is typed stays on the screen to be sent again.
 */
import {
  MAX_FINDINGS,
  MAX_HISTORY,
  MAX_ILLNESS,
  MAX_PURPOSE,
  MAX_REFERRAL_REASON,
  MAX_REFERRED_TO,
  MAX_REMARKS,
  type CertificateKind,
  type PatientSummary,
} from '@clinickel/contracts';
import { restDays } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, ConfirmDialog, TextArea, TextField, useToast } from '@clinickel/ui';
import { useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { blankDraft, contentOf, type Draft } from './draft.ts';
import { fromRecord } from './fromRecord.ts';

export function CertificateForm({
  kind,
  patient,
  today,
  onIssued,
  onDiscard,
}: {
  kind: CertificateKind;
  patient: PatientSummary;
  today: string;
  onIssued: () => void;
  onDiscard: () => void;
}) {
  const t = useI18n().t;
  const words = t.certificates;
  const send = useRepeatablePost();
  const toast = useToast();
  const [draft, setDraft] = useState(() => blankDraft(today));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const made = contentOf(kind, draft, today);

  const set = (change: Partial<Draft>) => setDraft((now) => ({ ...now, ...change }));
  const field = (name: Exclude<keyof Draft, 'urgent'>) => ({
    value: draft[name],
    onChange: (event: { target: { value: string } }) => set({ [name]: event.target.value }),
  });

  async function addFromRecord(into: 'findings' | 'history', of: 'fitness' | 'referral') {
    setError(undefined);
    try {
      const lines = await fromRecord(patient.id, of);
      const most = into === 'findings' ? MAX_FINDINGS : MAX_HISTORY;
      setDraft((now) => ({
        ...now,
        [into]: [now[into], lines].filter(Boolean).join('\n').slice(0, most),
      }));
    } catch {
      setError(words.fromRecordFailed);
    }
  }

  async function issue() {
    if (pending || !('content' in made)) return;
    setPending(true);
    setError(undefined);
    try {
      await send('/api/certificates/issue', { patientId: patient.id, content: made.content });
      toast.show({ tone: 'success', title: words.done });
      onIssued();
    } catch (thrown) {
      const lost = thrown instanceof ApiError && thrown.code === 'unreachable';
      setError(lost ? words.unreached : words.failed);
    } finally {
      setPending(false);
    }
  }

  const fromButton = (into: 'findings' | 'history', of: 'fitness' | 'referral') => (
    <Button className="self-start" onClick={() => void addFromRecord(into, of)}>
      {words.fromRecord}
    </Button>
  );
  const issueButton = (
    <Button variant="primary" disabled={pending || !('content' in made)}>
      {words.issue}
    </Button>
  );

  return (
    <form
      aria-label={words.newNamed[kind]}
      className="flex flex-col items-stretch gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => event.preventDefault()}
    >
      <h3 className="font-medium">{words.newNamed[kind]}</h3>
      {kind === 'medical' && (
        <>
          <TextField label={words.illness} required maxLength={MAX_ILLNESS} {...field('illness')} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={words.restFrom} type="date" required {...field('restFrom')} />
            <TextField label={words.restTo} type="date" required {...field('restTo')} />
          </div>
          {draft.restFrom && draft.restTo && restDays(draft.restFrom, draft.restTo) > 0 && (
            <p className="text-muted">{words.days(restDays(draft.restFrom, draft.restTo))}</p>
          )}
        </>
      )}
      {kind === 'fitness' && (
        <>
          <TextField
            label={words.purpose}
            hint={words.purposeHint}
            required
            maxLength={MAX_PURPOSE}
            {...field('purpose')}
          />
          <TextField label={words.fitFrom} type="date" required {...field('fitFrom')} />
          <TextArea label={words.findings} maxLength={MAX_FINDINGS} {...field('findings')} />
          {fromButton('findings', 'fitness')}
        </>
      )}
      {kind === 'referral' && (
        <>
          <TextField
            label={words.to}
            hint={words.toHint}
            required
            maxLength={MAX_REFERRED_TO}
            {...field('to')}
          />
          <Checkbox
            label={words.urgent}
            checked={draft.urgent}
            onChange={(event) => set({ urgent: event.target.checked })}
          />
          <TextArea
            label={words.reason}
            required
            maxLength={MAX_REFERRAL_REASON}
            {...field('reason')}
          />
          <TextArea label={words.history} rows={6} maxLength={MAX_HISTORY} {...field('history')} />
          {fromButton('history', 'referral')}
        </>
      )}
      <TextArea label={words.remarks} rows={2} maxLength={MAX_REMARKS} {...field('remarks')} />
      {'problem' in made && (
        <p className={made.problem === 'fill' ? 'text-muted' : 'text-danger'}>
          {made.problem === 'fill' ? words.fill : words.problems[made.problem]}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {'content' in made ? (
          <ConfirmDialog
            title={words.confirm(words.kinds[kind], patient.fullName)}
            description={words.confirmText}
            confirmLabel={words.issue}
            trigger={issueButton}
            onConfirm={() => void issue()}
          />
        ) : (
          issueButton
        )}
        <Button variant="quiet" onClick={onDiscard}>
          {words.discard}
        </Button>
      </div>
    </form>
  );
}
