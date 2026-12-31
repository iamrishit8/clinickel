/** Recording and withdrawing consent. Run these through `execute`. */
import {
  recordConsentInput,
  withdrawConsentInput,
  type ConsentDecision,
} from '@clinickel/contracts';
import {
  AppError,
  CONSENT_PERMISSIONS as may,
  newId,
  NOTICE_VERSION,
  refusesDecider,
  type Actor,
  type ConsentRefusal,
} from '@clinickel/core';
import { insertConsentEvent, type TenantTx } from '@clinickel/db';
import type { z } from 'zod';
import { holdPatients, mustBeCurrent } from '../patients/commands.ts';
import { defineCommand, type AuditedRecord } from '../pipeline/command.ts';
import { consentOf } from './standing.ts';

const REFUSALS: Record<ConsentRefusal, string> = {
  age_unknown: 'Add the patient’s age before recording consent.',
  guardian_needed: 'This patient is under 18: a parent or guardian must decide.',
  legal_guardian_only: 'An adult decides for themselves, or through a legal guardian.',
};

type Decided = z.output<typeof withdrawConsentInput> & Partial<z.output<typeof recordConsentInput>>;

async function decide(
  tx: TenantTx,
  actor: Actor,
  decision: ConsentDecision,
  input: Decided,
): Promise<{ result: null; audit: [AuditedRecord] }> {
  const { patientId, purpose, language, method, guardian } = input;
  await holdPatients(tx);
  const patient = await mustBeCurrent(tx, patientId);
  // Taken under the lock, so that decisions are in the order they were saved.
  const recordedAt = new Date();
  const { age, purposes, events } = await consentOf(tx, patient, recordedAt);
  const refusal = refusesDecider(age, decision, guardian?.relation ?? null);
  if (refusal) throw new AppError('validation_failed', REFUSALS[refusal]);
  const state = purposes.find((one) => one.purpose === purpose)?.state;
  if (decision === 'withdrawn' && state !== 'given' && state !== 'renew') {
    throw new AppError('conflict', 'There is no consent to withdraw.');
  }
  const recorded = {
    purpose,
    decision,
    language,
    method,
    noticeLanguage: input.noticeLanguage ?? null,
    noticeVersion: input.noticeVersion ?? null,
    guardianName: guardian?.name ?? null,
    guardianRelation: guardian?.relation ?? null,
  };
  await insertConsentEvent(tx, {
    ...recorded,
    id: newId(),
    clinicId: actor.clinicId,
    patientId,
    recordedBy: actor.kind === 'staff' ? actor.staffId : null,
    // What this agreement was made knowing of, so that only those withdrawals are undone.
    answers:
      decision === 'given'
        ? events
            .filter((event) => event.purpose === purpose && event.decision === 'withdrawn')
            .map((event) => event.id)
        : null,
    createdAt: recordedAt,
  });
  return {
    result: null,
    // Against the patient, so that the log can name them and be narrowed to them.
    audit: [
      {
        entityType: 'consent',
        entityId: patientId,
        after: {
          purpose,
          decision,
          toldIn: language,
          noticeLanguage: recorded.noticeLanguage,
          noticeVersion: recorded.noticeVersion,
          agreedHow: method,
          guardianName: recorded.guardianName,
          guardianRelation: recorded.guardianRelation,
        },
      },
    ],
  };
}

export const recordConsent = defineCommand({
  permission: may.record,
  input: recordConsentInput,
  run({ tx, actor, input }) {
    // A device that has been offline may hold wording that has since been replaced.
    if (input.noticeVersion !== NOTICE_VERSION) {
      throw new AppError('conflict', 'The consent wording has changed. Reload and read it again.');
    }
    return decide(tx, actor, 'given', input);
  },
});

export const withdrawConsent = defineCommand({
  permission: may.withdraw,
  input: withdrawConsentInput,
  run: ({ tx, actor, input }) => decide(tx, actor, 'withdrawn', input),
});
