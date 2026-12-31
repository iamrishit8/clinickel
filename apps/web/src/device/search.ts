/** Looking through the records kept here, much as the hub looks through all of them. */
import type { PatientSummary } from '@clinickel/contracts';
import { nameWords } from '@clinickel/core';

export function searchKept(patients: readonly PatientSummary[], text: string): PatientSummary[] {
  if (/^[\d\s().+-]+$/.test(text)) {
    const digits = text.replace(/\D/g, '').slice(-10);
    return digits.length < 4 ? [] : patients.filter((one) => one.phone.includes(digits));
  }
  const wanted = nameWords(text);
  if (wanted.length === 0) return [];
  return patients.filter((one) => {
    const name = one.fullName.toLocaleLowerCase();
    return wanted.every((word) => name.includes(word.toLocaleLowerCase()));
  });
}
