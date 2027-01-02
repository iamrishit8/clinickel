/**
 * What the hub's safety check says of the prescription on screen. Nothing here reads as safe
 * unless the check ran on these very lines and could look at everything.
 */
import {
  MAX_OVERRIDE_REASON,
  MAX_OVERRIDES,
  MIN_OVERRIDE_REASON,
  type PrescriptionLine,
  type SafetyOverride,
  type SafetyReport,
  type SafetyWarning,
} from '@clinickel/contracts';
import { needsReason, overrideFor } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField, ToneBadge } from '@clinickel/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';

const TONES = { severe: 'danger', moderate: 'warning', minor: 'info' } as const;

function Reason({
  warning,
  overrides,
  onChange,
}: {
  warning: SafetyWarning;
  overrides: readonly SafetyOverride[];
  onChange: (overrides: SafetyOverride[]) => void;
}) {
  const words = useI18n().t.prescriptions.safety;
  const [reason, setReason] = useState('');
  const given = overrideFor(warning, overrides);
  const others = overrides.filter((one) => one !== given);
  const named = [...warning.about, ...warning.medicines].join(', ');

  if (given) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="ck-user-text">{words.overridden(given.reason)}</p>
        <Button
          variant="quiet"
          aria-label={words.withdrawFor(named)}
          onClick={() => onChange(others)}
        >
          {words.withdraw}
        </Button>
      </div>
    );
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (text.length < MIN_OVERRIDE_REASON) return;
    const added = { key: warning.key, lines: warning.lines, reason: text };
    onChange([...others, added].slice(-MAX_OVERRIDES));
  }
  return (
    <form onSubmit={submit} className="flex flex-col items-start gap-2">
      <TextField
        label={words.reason}
        hint={words.reasonHint}
        maxLength={MAX_OVERRIDE_REASON}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Button type="submit" disabled={reason.trim().length < MIN_OVERRIDE_REASON}>
        {words.override}
      </Button>
    </form>
  );
}

/** The hub's check of these very lines. Signing uses the same answer as the panel shows. */
export function useSafetyCheck(
  patientId: string,
  items: PrescriptionLine[],
  /** Rises when the patient's record changes, to ask again. */
  revision: number,
) {
  const { answer, problem, refresh } = useAnswer<SafetyReport>(
    '/api/prescriptions/check',
    items.length > 0 ? { patientId, items, revision } : undefined,
  );
  // The record may have been changed on another screen meanwhile.
  useEffect(() => {
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  // An answer that could not be asked again may no longer hold.
  return { report: problem ? undefined : answer, problem, refresh };
}

export function SafetyPanel({
  items,
  check: { report, problem, refresh },
  overrides,
  onOverrides,
}: {
  items: PrescriptionLine[];
  check: ReturnType<typeof useSafetyCheck>;
  overrides: readonly SafetyOverride[];
  onOverrides: (overrides: SafetyOverride[]) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.prescriptions.safety;
  const source = report?.source;

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h3 className="font-medium">{words.title}</h3>
      {items.length === 0 ? (
        <p className="text-muted">{words.waiting}</p>
      ) : !report ? (
        <div className="flex flex-col items-start gap-2">
          <ToneBadge tone="warning" label={words.notChecked} />
          <p role="status">{problem ? words.unreached : words.checking}</p>
          {problem && <Button onClick={refresh}>{words.again}</Button>}
        </div>
      ) : (
        <>
          {report.warnings.length > 0 && (
            <ul aria-label={words.warnings} className="flex flex-col gap-2">
              {report.warnings.map((warning) => (
                <li
                  key={`${warning.key} ${warning.lines.join()} ${warning.medicines.join()}`}
                  className={`flex flex-col items-start gap-1 rounded-lg border bg-surface px-3 py-2 ${
                    warning.severity === 'severe' ? 'border-2 border-danger' : 'border-border'
                  }`}
                >
                  <ToneBadge
                    tone={TONES[warning.severity]}
                    label={words.severity[warning.severity]}
                  />
                  <span className="ck-user-text font-medium">
                    {words.kinds[warning.kind]}: {warning.about.join(' + ')}
                  </span>
                  <span className="ck-user-text">{warning.medicines.join(', ')}</span>
                  {warning.note && (
                    <span lang="en" className="text-muted">
                      {warning.note}
                    </span>
                  )}
                  {needsReason(warning) && (
                    <Reason warning={warning} overrides={overrides} onChange={onOverrides} />
                  )}
                </li>
              ))}
            </ul>
          )}
          {report.notChecked.length > 0 ? (
            <div className="flex flex-col items-start gap-1">
              <ToneBadge tone="warning" label={words.notChecked} />
              <ul aria-label={words.notChecked} className="flex flex-col gap-1">
                {report.notChecked.map((one, index) => (
                  <li key={index} className="ck-user-text">
                    {'name' in one ? words.missed[one.what](one.name) : words.missed[one.what]}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            report.warnings.length === 0 && <p role="status">{words.clear}</p>
          )}
          {source && (
            <p className="text-muted">
              {words.source(source.name, formatDate(locale, source.updatedOn))}
            </p>
          )}
          {source?.demonstration && <p className="text-warning">{words.demonstration}</p>}
        </>
      )}
    </section>
  );
}
