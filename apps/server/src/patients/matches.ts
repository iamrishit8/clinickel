/** Looking for another record of the same person. */
import type { PatientDetails, PatientMatch, PatientSummary } from '@clinickel/contracts';
import { matchPatients, type Identifying, type MatchStrength } from '@clinickel/core';
import { duplicateCandidates, type PatientRow, type TenantTx } from '@clinickel/db';

export const detailsOf = (row: PatientRow): PatientDetails => ({
  fullName: row.fullName,
  phone: row.phone,
  sex: row.sex,
  dateOfBirth: row.dateOfBirth,
  dateOfBirthEstimated: row.dateOfBirthEstimated,
  preferredLanguage: row.preferredLanguage as PatientDetails['preferredLanguage'],
});

const strongest = (found: (MatchStrength | undefined)[]) =>
  found.includes('likely') ? 'likely' : found.find(Boolean);

export const summaryOf = (row: PatientRow): PatientSummary => ({
  id: row.id,
  registeredAt: row.createdAt.toISOString(),
  ...detailsOf(row),
});

/**
 * Records in use that may be the person described. `known` is everything written about them: one
 * set of details, or those of each record already merged together.
 */
export async function findMatches(
  tx: TenantTx,
  known: Identifying[],
  ownId?: string,
): Promise<PatientMatch[]> {
  const candidates = await duplicateCandidates(tx, {
    phones: known.map((one) => one.phone),
    datesOfBirth: known.flatMap((one) =>
      one.dateOfBirth && !one.dateOfBirthEstimated ? [one.dateOfBirth] : [],
    ),
  });
  return candidates
    .filter(({ patient }) => patient.id !== ownId)
    .flatMap(({ patient, records }) => {
      const strength = strongest(
        records.flatMap((record) => known.map((one) => matchPatients(one, record))),
      );
      return strength ? [{ patient: summaryOf(patient), strength }] : [];
    })
    .sort((a, b) => Number(b.strength === 'likely') - Number(a.strength === 'likely'));
}
