/**
 * Where a patient's consent stands. Anything that sends or shares asks here first, and goes
 * ahead only on `given`.
 */
import { CONSENT_PURPOSES } from '@clinickel/contracts';
import { ageGroup, consentState, todayInIndia } from '@clinickel/core';
import { consentEventsFor, patientGroup, type PatientRow, type TenantTx } from '@clinickel/db';

/** `patient` is the record in use. Decisions on records merged into it count too. */
export async function consentOf(tx: TenantTx, patient: PatientRow, now = new Date()) {
  const records = await patientGroup(tx, patient.id);
  const events = await consentEventsFor(
    tx,
    records.map((record) => record.id),
  );
  const today = todayInIndia(now);
  const decisions = events.map((event) => ({
    id: event.id,
    purpose: event.purpose,
    decision: event.decision,
    byGuardian: event.guardianName !== null,
    recordedAt: event.createdAt,
    answers: event.answers,
  }));
  return {
    age: ageGroup(patient.dateOfBirth, today),
    purposes: CONSENT_PURPOSES.map((purpose) => ({
      purpose,
      state: consentState(decisions, purpose, patient.dateOfBirth, today),
    })),
    events,
  };
}
