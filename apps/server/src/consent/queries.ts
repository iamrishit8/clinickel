/** What a patient has agreed to. Run through `query`. */
import {
  patientInput,
  type ConsentEntry,
  type ConsentOverview,
  type NoticeLanguage,
  type PatientLanguage,
} from '@clinickel/contracts';
import { AppError, CONSENT_PERMISSIONS as may } from '@clinickel/core';
import { currentPatients, listMemberships, type ConsentEventRow } from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';
import { consentOf } from './standing.ts';

function entryOf(event: ConsentEventRow, staff: Map<string, string>): ConsentEntry {
  const { noticeLanguage, noticeVersion, guardianName, guardianRelation, recordedBy } = event;
  return {
    id: event.id,
    purpose: event.purpose,
    decision: event.decision,
    language: event.language as PatientLanguage,
    notice:
      noticeLanguage && noticeVersion
        ? { language: noticeLanguage as NoticeLanguage, version: noticeVersion }
        : null,
    method: event.method,
    guardian:
      guardianName && guardianRelation ? { name: guardianName, relation: guardianRelation } : null,
    recordedAt: event.createdAt.toISOString(),
    recordedBy: (recordedBy && staff.get(recordedBy)) || null,
  };
}

export const readConsent = defineQuery({
  permission: may.read,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const { age, purposes, events } = await consentOf(tx, patient);
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const result: ConsentOverview = {
      age,
      purposes,
      history: events.map((event) => entryOf(event, staff)).reverse(),
    };
    return { result, viewed: [{ entityType: 'consent', entityId: patient.id }] };
  },
});
