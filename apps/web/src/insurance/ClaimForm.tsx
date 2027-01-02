import type { ClaimedBill, PatientSummary, Policy } from '@clinickel/contracts';
import { policyCover } from '@clinickel/core';
import { formatDate, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField } from '@clinickel/ui';
import { useState } from 'react';
import { Check, SaveForm } from './SaveForm.tsx';

export function ClaimForm({
  patient,
  policies,
  bills,
  onSaved,
  onDiscard,
}: {
  patient: PatientSummary;
  /** Those in use, at least one. */
  policies: Policy[];
  bills: ClaimedBill[];
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.insurance;
  const [policyId, setPolicyId] = useState(policies[0]?.id ?? '');
  const [chosen, setChosen] = useState<string[]>([]);
  const policy = policies.find((one) => one.id === policyId);
  const picked = bills.filter((one) => chosen.includes(one.id));

  return (
    <SaveForm
      title={words.newClaim}
      help={words.claimHelp}
      confirm={words.prepare}
      path="/api/insurance/prepare"
      body={
        policy && picked.length > 0
          ? { patientId: patient.id, policyId: policy.id, billIds: picked.map((one) => one.id) }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <SelectField
        label={words.policy}
        value={policyId}
        onChange={(event) => setPolicyId(event.target.value)}
        options={policies.map((one) => ({
          value: one.id,
          label: `${one.insurer} · ${one.policyNumber}`,
        }))}
      />
      {bills.length === 0 ? (
        <p className="text-muted">{words.noBills}</p>
      ) : (
        <fieldset className="flex flex-col gap-1">
          <legend className="font-medium">{words.bills}</legend>
          {bills.map((bill) => {
            const cover = policy ? policyCover(policy, bill.date) : 'not_checked';
            return (
              <Check
                key={bill.id}
                label={[
                  bill.number,
                  formatDate(locale, bill.date),
                  formatMoney(locale, bill.totalPaise),
                ].join(' · ')}
                note={
                  cover === 'outside'
                    ? words.outside
                    : cover === 'not_checked'
                      ? words.notChecked
                      : undefined
                }
                checked={chosen.includes(bill.id)}
                onChange={(on) =>
                  setChosen(on ? [...chosen, bill.id] : chosen.filter((id) => id !== bill.id))
                }
              />
            );
          })}
        </fieldset>
      )}
      <p className="font-medium" role="status">
        {words.total(
          formatMoney(
            locale,
            picked.reduce((total, one) => total + one.totalPaise, 0),
          ),
        )}
      </p>
    </SaveForm>
  );
}
