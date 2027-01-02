/** How a patient is written on screen. */
import type { PatientSummary } from '@clinickel/contracts';
import { ageOn, monthsOn, todayInIndia } from '@clinickel/core';
import { formatNumber, type Locale, type Messages } from '@clinickel/i18n';

export const showPhone = (phone: string) => phone.replace(/^\+91(\d{5})(\d{5})$/, '$1 $2');

export function ageText(
  locale: Locale,
  t: Messages,
  {
    dateOfBirth,
    dateOfBirthEstimated,
  }: Pick<PatientSummary, 'dateOfBirth' | 'dateOfBirthEstimated'>,
  today = todayInIndia(new Date()),
) {
  const words = t.patients;
  if (!dateOfBirth) return words.ageUnknown;
  const years = ageOn(dateOfBirth, today);
  if (dateOfBirthEstimated) return words.aboutYears(formatNumber(locale, years));
  // A baby's age in years says too little.
  return years < 2
    ? words.months(formatNumber(locale, monthsOn(dateOfBirth, today)))
    : words.years(formatNumber(locale, years));
}

export const summaryLine = (locale: Locale, t: Messages, patient: PatientSummary) =>
  [t.patients.sexes[patient.sex], ageText(locale, t, patient), showPhone(patient.phone)].join(
    ' · ',
  );
