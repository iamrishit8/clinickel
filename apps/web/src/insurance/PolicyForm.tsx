import {
  HOLDER_RELATIONS,
  MAX_INSURER_NAME,
  MAX_POLICY_NUMBER,
  type HolderRelation,
  type PatientSummary,
  type Policy,
} from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { Check, SaveForm } from './SaveForm.tsx';

const orNull = (typed: string) => typed.trim() || null;

export function PolicyForm({
  patient,
  policy,
  onSaved,
  onDiscard,
}: {
  patient: PatientSummary;
  /** Absent to add one. */
  policy?: Policy;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const words = useI18n().t.insurance;
  const [typed, setTyped] = useState({
    insurer: policy?.insurer ?? '',
    tpa: policy?.tpa ?? '',
    policyNumber: policy?.policyNumber ?? '',
    memberId: policy?.memberId ?? '',
    holderName: policy?.holderName ?? patient.fullName,
    employer: policy?.employer ?? '',
    validFrom: policy?.validFrom ?? '',
    validTo: policy?.validTo ?? '',
  });
  const [relation, setRelation] = useState<HolderRelation>(policy?.relation ?? 'self');
  const [active, setActive] = useState(policy?.active ?? true);
  const field = (name: keyof typeof typed, maxLength?: number) => ({
    label: words[name],
    autoComplete: 'off',
    maxLength,
    value: typed[name],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [name]: event.target.value }),
  });
  const wrongDates = Boolean(typed.validFrom && typed.validTo && typed.validTo < typed.validFrom);
  const ready =
    typed.insurer.trim().length >= 2 &&
    typed.policyNumber.trim() !== '' &&
    typed.holderName.trim().length >= 2 &&
    !wrongDates;

  return (
    <SaveForm
      title={policy ? words.editPolicy : words.addPolicy}
      help={words.policyHelp}
      confirm={words.savePolicy}
      path="/api/insurance/policies/save"
      body={
        ready
          ? {
              policyId: policy?.id,
              patientId: policy?.patientId ?? patient.id,
              insurer: typed.insurer.trim(),
              tpa: orNull(typed.tpa),
              policyNumber: typed.policyNumber.trim(),
              memberId: orNull(typed.memberId),
              holderName: typed.holderName.trim(),
              relation,
              employer: orNull(typed.employer),
              validFrom: orNull(typed.validFrom),
              validTo: orNull(typed.validTo),
              active,
            }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField {...field('insurer', MAX_INSURER_NAME)} />
        <TextField {...field('tpa', MAX_INSURER_NAME)} />
        <TextField {...field('policyNumber', MAX_POLICY_NUMBER)} />
        <TextField {...field('memberId', MAX_POLICY_NUMBER)} />
        <TextField {...field('holderName', MAX_INSURER_NAME)} />
        <SelectField
          label={words.relation}
          value={relation}
          onChange={(event) => setRelation(event.target.value as HolderRelation)}
          options={HOLDER_RELATIONS.map((value) => ({ value, label: words.relations[value] }))}
        />
        <TextField {...field('employer', MAX_INSURER_NAME)} />
        <TextField {...field('validFrom')} type="date" />
        <TextField
          {...field('validTo')}
          type="date"
          error={wrongDates ? words.datesWrong : undefined}
        />
      </div>
      {policy && <Check label={words.inUse} checked={active} onChange={setActive} />}
    </SaveForm>
  );
}
