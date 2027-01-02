/**
 * Lines from the patient's record for the doctor to keep, change or remove before issuing. In
 * English, as the document is. Allergies never asked about say so, never "none".
 */
import type { ClinicalSummary, VitalsAnswer } from '@clinickel/contracts';
import { todayInIndia } from '@clinickel/core';
import { formatDate, messages } from '@clinickel/i18n';
import { post } from '../auth/api.ts';
import { valuesInWords } from '../vitals/describe.ts';

export async function fromRecord(patientId: string, kind: 'fitness' | 'referral') {
  const t = messages.en;
  const [latest] = (await post<VitalsAnswer>('/api/vitals/read', { patientId })).readings;
  const vitals =
    latest &&
    `Vital signs on ${formatDate('en', todayInIndia(new Date(latest.takenAt)))}: ${valuesInWords('en', t, latest.values)}`;
  if (kind === 'fitness') return vitals ?? '';
  const summary = await post<ClinicalSummary>('/api/clinical/summary', { patientId });
  const { state, entries } = summary.allergies;
  const allergies =
    state === 'listed'
      ? entries.map((one) => one.name).join(', ')
      : state === 'none_known'
        ? 'None known'
        : 'Not recorded';
  const medicines = [...summary.medicines, ...summary.prescribed].map((one) => one.name);
  return [
    `Allergies: ${allergies}`,
    summary.conditions.length > 0 &&
      `Known conditions: ${summary.conditions.map((one) => one.name).join(', ')}`,
    `Current medicines: ${medicines.length > 0 ? medicines.join(', ') : 'None recorded'}`,
    vitals,
  ]
    .filter(Boolean)
    .join('\n');
}
