/** What was typed into the patient form, checked and turned into what is saved. */
import {
  mobileNumber,
  PATIENT_LANGUAGES,
  SEXES,
  type PatientDetails,
  type PatientLanguage,
  type PatientSummary,
  type Sex,
} from '@clinickel/contracts';
import { ageOn, dateOfBirthFromAge, isPlausibleDateOfBirth, OLDEST_AGE } from '@clinickel/core';

export interface Typed {
  fullName: string;
  phone: string;
  sex: string;
  age: string;
  dateOfBirth: string;
  preferredLanguage: string;
}

export type Wrong = 'fullName' | 'phone' | 'sex' | 'age' | 'dateOfBirth';

/** The editable part of a record. */
export const detailsOf = ({
  fullName,
  phone,
  sex,
  dateOfBirth,
  dateOfBirthEstimated,
  preferredLanguage,
}: PatientDetails): PatientDetails => ({
  fullName,
  phone,
  sex,
  dateOfBirth,
  dateOfBirthEstimated,
  preferredLanguage,
});

export function typedFrom(
  patient: PatientSummary | undefined,
  start: { phone?: string; fullName?: string; preferredLanguage: string },
  today: string,
): Typed {
  if (!patient) return { sex: '', age: '', dateOfBirth: '', fullName: '', phone: '', ...start };
  const { fullName, phone, sex, dateOfBirth, dateOfBirthEstimated, preferredLanguage } = patient;
  return {
    fullName,
    phone: phone.replace(/^\+91/, ''),
    sex,
    preferredLanguage,
    age: dateOfBirth && dateOfBirthEstimated ? String(ageOn(dateOfBirth, today)) : '',
    dateOfBirth: dateOfBirth && !dateOfBirthEstimated ? dateOfBirth : '',
  };
}

/** A date of birth wins over an age. An age left as it was keeps the date it came from. */
function birth(typed: Typed, today: string, before: PatientSummary | undefined) {
  if (typed.dateOfBirth) {
    return isPlausibleDateOfBirth(typed.dateOfBirth, today)
      ? { dateOfBirth: typed.dateOfBirth, dateOfBirthEstimated: false }
      : ('dateOfBirth' as const);
  }
  if (!typed.age) return { dateOfBirth: null, dateOfBirthEstimated: false };
  const age = Number(typed.age);
  if (!/^\d{1,3}$/.test(typed.age) || age > OLDEST_AGE) return 'age' as const;
  const unchanged =
    before?.dateOfBirthEstimated && before.dateOfBirth && ageOn(before.dateOfBirth, today) === age;
  return {
    dateOfBirth: unchanged ? before.dateOfBirth : dateOfBirthFromAge(age, today),
    dateOfBirthEstimated: true,
  };
}

export function readForm(
  typed: Typed,
  today: string,
  before?: PatientSummary,
): { details: PatientDetails } | { wrong: Wrong[] } {
  const fullName = typed.fullName.trim();
  const phone = mobileNumber.safeParse(typed.phone);
  const sex = SEXES.find((one): one is Sex => one === typed.sex);
  const born = birth(typed, today, before);
  if (!fullName || !phone.success || !sex || typeof born === 'string') {
    const wrong: (Wrong | false)[] = [
      !phone.success && 'phone',
      !fullName && 'fullName',
      !sex && 'sex',
      typeof born === 'string' && born,
    ];
    return { wrong: wrong.filter((field) => field !== false) };
  }
  const preferredLanguage = (
    Object.hasOwn(PATIENT_LANGUAGES, typed.preferredLanguage) ? typed.preferredLanguage : 'en'
  ) as PatientLanguage;
  return { details: { fullName, phone: phone.data, sex, preferredLanguage, ...born } };
}
