/**
 * Signing today's prescription. It is done by the hub, on what the hub has saved and with its own
 * safety check, so it needs the hub; it needs no internet.
 */
import type { PatientSummary, Prescription, SignedPrescription } from '@clinickel/contracts';
import { findingsOf, overrideFor, samePrescription, unexplained } from '@clinickel/core';
import { formatDateTime, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, useToast } from '@clinickel/ui';
import { useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import type { useSafetyCheck } from './SafetyPanel.tsx';

export function Signing({
  patient,
  date,
  value,
  safety: { report },
  signed,
  ready,
  onSigned,
  onChanged,
}: {
  patient: PatientSummary;
  date: string;
  value: Prescription;
  safety: ReturnType<typeof useSafetyCheck>;
  /** The asking doctor's signed version of this visit that stands. */
  signed: SignedPrescription | undefined;
  /** What is on screen is what the hub has. */
  ready: boolean;
  onSigned: () => void;
  /** The hub found something this screen did not show. */
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.prescriptions.signing;
  const send = useRepeatablePost();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const empty = value.items.length === 0 && !value.advice.trim();
  const medicines = value.items.length > 0;
  // A reason for a warning that no longer shows is not signed, so it is no change.
  const overrides = report
    ? value.overrides?.filter((one) =>
        report.warnings.some((warning) => overrideFor(warning, [one])),
      )
    : value.overrides;
  const same =
    signed !== undefined && samePrescription(signed.prescription, { ...value, overrides });
  const blocked = !ready
    ? words.needSaved
    : medicines && !report
      ? words.needCheck
      : medicines && report && unexplained(report.warnings, value.overrides).length > 0
        ? words.needReason
        : undefined;

  async function sign() {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      await send('/api/prescriptions/sign', {
        patientId: patient.id,
        date,
        prescription: value,
        checked: medicines && report ? findingsOf(report) : [],
      });
      toast.show({ tone: 'success', title: words.done });
      onSigned();
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.unreached
          : code === 'conflict'
            ? words.changedMeanwhile
            : words.failed,
      );
      if (code === 'conflict') onChanged();
    } finally {
      setPending(false);
    }
  }

  // Nothing written, and nothing signed to withdraw.
  if (empty && !signed) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      {signed && (
        <p className={same ? 'text-muted' : 'text-warning'}>
          {words.signed(
            formatNumber(locale, signed.version),
            formatDateTime(locale, new Date(signed.signedAt)),
          )}
          {!same && ` ${words.changed}`}
        </p>
      )}
      {!same && (
        <>
          {blocked ? (
            <>
              <Button variant="primary" disabled>
                {signed ? words.signNew : words.sign}
              </Button>
              <p className="text-muted">{blocked}</p>
            </>
          ) : (
            <ConfirmDialog
              title={words.confirm(patient.fullName)}
              description={[
                !medicines && signed && words.confirmWithdraw,
                medicines && report && report.notChecked.length > 0 && words.confirmGaps,
                words.confirmText,
              ]
                .filter(Boolean)
                .join(' ')}
              confirmLabel={signed ? words.signNew : words.sign}
              trigger={
                <Button variant="primary" disabled={pending}>
                  {signed ? words.signNew : words.sign}
                </Button>
              }
              onConfirm={() => void sign()}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
