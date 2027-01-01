/** Who the visit is for, and their agreement. Saves nothing unless the booking is made. */
import { SEXES, type Sex } from '@clinickel/contracts';
import {
  ADULT_AGE,
  CONSENT_NOTICES,
  GUARDIAN_RELATIONS,
  NOTICE_VERSION,
  OLDEST_AGE,
  type GuardianRelation,
} from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Checkbox, SelectField, TextField } from '@clinickel/ui';

export interface Details {
  fullName: string;
  sex: Sex | '';
  age: string;
  guardianName: string;
  relation: GuardianRelation;
  agreed: boolean;
}

export const NO_DETAILS: Details = {
  fullName: '',
  sex: '',
  age: '',
  guardianName: '',
  relation: 'mother',
  agreed: false,
};

const yearsOf = (age: string) => (/^\d{1,3}$/.test(age) ? Number(age) : undefined);

/** What is sent for these details, or nothing while something is missing. */
export function bookedFor({ fullName, sex, age, guardianName, relation, agreed }: Details) {
  const years = yearsOf(age);
  const child = years !== undefined && years < ADULT_AGE;
  if (!fullName.trim() || !sex || years === undefined || years > OLDEST_AGE || !agreed) return;
  if (child && !guardianName.trim()) return;
  return {
    fullName,
    sex,
    age: years,
    guardian: child ? { name: guardianName, relation } : null,
  };
}

export function PatientDetails({
  details,
  change,
}: {
  details: Details;
  change: (more: Partial<Details>) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.visit;
  const years = yearsOf(details.age);
  const child = years !== undefined && years < ADULT_AGE;
  return (
    <>
      <TextField
        label={words.name}
        autoComplete="name"
        value={details.fullName}
        onChange={(event) => change({ fullName: event.target.value })}
      />
      <SelectField
        label={words.sex}
        value={details.sex}
        onChange={(event) => change({ sex: event.target.value as Sex | '' })}
        options={[
          { value: '', label: '—' },
          ...SEXES.map((value) => ({ value, label: words.sexes[value] })),
        ]}
      />
      <TextField
        label={words.age}
        inputMode="numeric"
        maxLength={3}
        value={details.age}
        onChange={(event) => change({ age: event.target.value })}
      />
      {child && (
        <>
          <p>{words.guardianTitle}</p>
          <TextField
            label={words.guardianName}
            value={details.guardianName}
            onChange={(event) => change({ guardianName: event.target.value })}
          />
          <SelectField
            label={words.relation}
            value={details.relation}
            onChange={(event) => change({ relation: event.target.value as GuardianRelation })}
            options={GUARDIAN_RELATIONS.map((value) => ({ value, label: words.relations[value] }))}
          />
        </>
      )}
      <p>{CONSENT_NOTICES[NOTICE_VERSION]?.[locale].care}</p>
      <Checkbox
        label={words.agree}
        checked={details.agreed}
        onChange={(event) => change({ agreed: event.target.checked })}
      />
    </>
  );
}
