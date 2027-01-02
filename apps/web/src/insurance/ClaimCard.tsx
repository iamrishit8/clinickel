/** One claim: where it stands, what has happened to it, and what may be done next. */
import type { Claim, ClaimPack, ClinicSetup } from '@clinickel/contracts';
import { INSURANCE_PERMISSIONS as may, type StaffRole } from '@clinickel/core';
import { formatDate, formatDateTime, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { ApiError, get, post } from '../auth/api.ts';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { useSite } from '../queue/useSite.ts';
import { certificateHref, publicAddress } from '../visit/links.ts';
import { usePackPrinter } from './PackSheet.tsx';
import { ReleaseForm } from './ReleaseForm.tsx';
import { StatusForm } from './StatusForm.tsx';

const nothing = {};
const getSetup = (path: string) => get<ClinicSetup>(path);

export function ClaimCard({
  claim,
  today,
  roles,
  onChanged,
  heading: Heading = 'h3',
}: {
  claim: Claim;
  today: string;
  roles: readonly StaffRole[];
  onChanged: () => void;
  /** One below the heading it sits under. */
  heading?: 'h2' | 'h3';
}) {
  const { locale, t } = useI18n();
  const words = t.insurance;
  const [open, setOpen] = useState<'status' | 'release'>();
  const [done, setDone] = useState<string>();
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string>();
  const site = useSite();
  // The logo is decoration, not part of the record, so today's is used.
  const setup = useAnswer(
    '/api/identity/setup',
    allows(roles, may.printClaims) ? nothing : undefined,
    getSetup,
  );
  const printer = usePackPrinter(setup.answer?.letterhead?.logo ?? null, (code) =>
    site?.url ? publicAddress(site.url, certificateHref(site.clinicId, code)) : undefined,
  );

  const day = (date: string) => formatDate(locale, date);
  const name = words.claimOf(
    claim.policy.insurer,
    formatDate(locale, claim.preparedAt.slice(0, 10)),
  );
  const cancelled = claim.bills.some((one) => one.cancelled);
  const saved = (message: string) => {
    setOpen(undefined);
    setDone(message);
    onChanged();
  };

  async function print() {
    setPrinting(true);
    setError(undefined);
    try {
      // Asked afresh each time, so that nothing since cancelled or replaced is printed.
      printer.print(await post<ClaimPack>('/api/insurance/pack', { claimId: claim.id }));
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.needsHub
          : code === 'conflict'
            ? (thrown as ApiError).message
            : words.loadFailed,
      );
    } finally {
      setPrinting(false);
    }
  }

  return (
    <li
      aria-label={name}
      className="ck-user-text flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Heading className="font-medium">
          {claim.patientName ? `${claim.patientName} · ${name}` : name}
        </Heading>
        <p className="font-medium">{words.statuses[claim.status]}</p>
      </div>
      <p className="text-muted">
        {words.number(claim.policy.policyNumber)} ·{' '}
        {words.claimed(formatMoney(locale, claim.claimedPaise))}
      </p>
      <ul>
        {claim.bills.map((bill) => (
          <li key={bill.id}>
            {[bill.number, day(bill.date), formatMoney(locale, bill.totalPaise)].join(' · ')}
            {bill.cancelled ? (
              <span className="text-warning"> · {words.billCancelled}</span>
            ) : bill.cover === 'outside' ? (
              <span className="text-warning"> · {words.outside}</span>
            ) : bill.cover === 'not_checked' ? (
              <span className="text-muted"> · {words.notChecked}</span>
            ) : null}
          </li>
        ))}
      </ul>
      <ul aria-label={words.history} className="border-l-2 border-border pl-3 text-muted">
        {claim.history.map((one) => (
          <li key={one.at}>
            {words.statuses[one.status]} · {day(one.date)}
            {one.amountPaise !== null && ` · ${formatMoney(locale, one.amountPaise)}`}
            {one.reference && ` · ${words.insurerRef(one.reference)}`}
            {one.note && ` · ${one.note}`}
            {one.by && ` · ${words.by(one.by)}`}
          </li>
        ))}
      </ul>
      {claim.release ? (
        <p>
          {words.releasedBy(
            claim.release.by ?? '',
            claim.release.prescriptions,
            claim.release.certificates,
          )}{' '}
          <span className="text-muted">{formatDateTime(locale, new Date(claim.release.at))}</span>
          {claim.release.diagnosis && (
            <span className="block">{words.diagnosisShown(claim.release.diagnosis)}</span>
          )}
        </p>
      ) : (
        <p className="text-muted">{words.noRelease}</p>
      )}
      {done && <p role="status">{done}</p>}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {open === 'status' ? (
        <StatusForm
          claim={claim}
          today={today}
          onSaved={() => saved(words.statusSaved)}
          onDiscard={() => setOpen(undefined)}
        />
      ) : open === 'release' ? (
        <ReleaseForm
          claim={claim}
          onSaved={() => saved(words.released)}
          onDiscard={() => setOpen(undefined)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {allows(roles, may.updateClaims) && (
            <Button
              onClick={() => {
                setDone(undefined);
                setOpen('status');
              }}
            >
              {words.update}
            </Button>
          )}
          {allows(roles, may.releaseToClaims) && (
            <Button
              onClick={() => {
                setDone(undefined);
                setOpen('release');
              }}
            >
              {words.release}
            </Button>
          )}
          {allows(roles, may.printClaims) && !cancelled && (
            <Button disabled={printing} onClick={() => void print()}>
              {printing ? words.preparing : words.print}
            </Button>
          )}
        </div>
      )}
      {printer.sheet}
    </li>
  );
}
