/** A patient's insurance policies and claims, on their page. */
import type { PatientInsurance, PatientSummary, Policy } from '@clinickel/contracts';
import { INSURANCE_PERMISSIONS as may, type StaffRole } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { ClaimCard } from './ClaimCard.tsx';
import { ClaimForm } from './ClaimForm.tsx';
import { PolicyForm } from './PolicyForm.tsx';

export function InsuranceSection({
  patient,
  roles,
}: {
  patient: PatientSummary;
  roles: readonly StaffRole[];
}) {
  const { locale, t } = useI18n();
  const words = t.insurance;
  const { answer, problem, refresh } = useAnswer<PatientInsurance>('/api/insurance/patient', {
    patientId: patient.id,
  });
  /** `add` or a policy being edited; `claim` to prepare one. */
  const [open, setOpen] = useState<'add' | 'claim' | Policy>();
  const [done, setDone] = useState<string>();
  const start = (what: 'add' | 'claim' | Policy) => {
    setDone(undefined);
    setOpen(what);
  };
  const saved = (message: string) => {
    setOpen(undefined);
    setDone(message);
    refresh();
  };
  const inUse = answer?.policies.filter((one) => one.active) ?? [];
  const close = () => setOpen(undefined);

  return (
    <section aria-label={words.title} className="flex flex-col gap-3">
      <h2 className="text-heading">{words.title}</h2>
      {!answer && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {done && <p role="status">{done}</p>}
      {answer && (
        <>
          {answer.policies.length === 0 ? (
            <p className="text-muted">{words.noPolicies}</p>
          ) : (
            <ul aria-label={words.policies} className="flex flex-col gap-2">
              {answer.policies.map((policy) => (
                <li key={policy.id} className="ck-user-text flex flex-wrap items-center gap-2">
                  <span>
                    <span className="font-medium">{policy.insurer}</span> ·{' '}
                    {words.number(policy.policyNumber)}
                    <span className="block text-muted">
                      {policy.validFrom && policy.validTo
                        ? words.validity(
                            formatDate(locale, policy.validFrom),
                            formatDate(locale, policy.validTo),
                          )
                        : words.noDates}
                      {!policy.active && ` · ${words.closed}`}
                    </span>
                  </span>
                  {allows(roles, may.savePolicies) && (
                    <Button
                      variant="quiet"
                      aria-label={words.editNamed(policy.insurer)}
                      onClick={() => start(policy)}
                    >
                      {words.editPolicy}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {open === 'add' ? (
            <PolicyForm
              patient={patient}
              onSaved={() => saved(words.policySaved)}
              onDiscard={close}
            />
          ) : typeof open === 'object' ? (
            <PolicyForm
              key={open.id}
              patient={patient}
              policy={open}
              onSaved={() => saved(words.policySaved)}
              onDiscard={close}
            />
          ) : open === 'claim' ? (
            <ClaimForm
              patient={patient}
              policies={inUse}
              bills={answer.claimable}
              onSaved={() => saved(words.prepared)}
              onDiscard={close}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {allows(roles, may.savePolicies) && (
                <Button onClick={() => start('add')}>{words.addPolicy}</Button>
              )}
              {allows(roles, may.prepareClaims) && inUse.length > 0 && (
                <Button onClick={() => start('claim')}>{words.newClaim}</Button>
              )}
            </div>
          )}
          {answer.claims.length === 0 ? (
            <p className="text-muted">{words.noClaims}</p>
          ) : (
            <ul aria-label={words.claims} className="flex flex-col gap-3">
              {answer.claims.map((claim) => (
                <ClaimCard
                  key={claim.id}
                  // The patient is the one on screen, so their name is not repeated.
                  claim={{ ...claim, patientName: null }}
                  today={answer.today}
                  roles={roles}
                  onChanged={refresh}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
