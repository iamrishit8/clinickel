/**
 * What a patient has agreed to, and who may decide it. Decisions are only ever added, so what
 * stands now is worked out from all of them.
 */
import {
  CONSENT_DECISIONS,
  CONSENT_METHODS,
  CONSENT_PURPOSES,
  GUARDIAN_RELATIONS,
  NOTICE_LANGUAGES,
  type AgeGroup,
  type ConsentDecision,
  type ConsentMethod,
  type ConsentPurpose,
  type ConsentState,
  type GuardianRelation,
  type NoticeLanguage,
} from '@clinickel/contracts';
import { ageOn, todayInIndia } from '../patients/age.ts';

export {
  CONSENT_DECISIONS,
  CONSENT_METHODS,
  CONSENT_PURPOSES,
  GUARDIAN_RELATIONS,
  NOTICE_LANGUAGES,
  type AgeGroup,
  type ConsentDecision,
  type ConsentMethod,
  type ConsentPurpose,
  type ConsentState,
  type GuardianRelation,
  type NoticeLanguage,
};

export const ADULT_AGE = 18;

export function ageGroup(dateOfBirth: string | null, today: string): AgeGroup {
  if (!dateOfBirth) return 'unknown';
  return ageOn(dateOfBirth, today) < ADULT_AGE ? 'minor' : 'adult';
}

export type ConsentRefusal = 'age_unknown' | 'guardian_needed' | 'legal_guardian_only';

/**
 * Why this person may not make this decision, if they may not. `guardian` is the guardian's
 * relation to the patient, or null when the patient decides for themselves. A child's parent or
 * lawful guardian decides; an adult decides for themselves unless they have a lawful guardian.
 * Stopping is never held up by a missing age.
 */
export function refusesDecider(
  age: AgeGroup,
  decision: ConsentDecision,
  guardian: GuardianRelation | null,
): ConsentRefusal | undefined {
  if (age === 'unknown') return decision === 'given' ? 'age_unknown' : undefined;
  if (age === 'minor') return guardian ? undefined : 'guardian_needed';
  return guardian && guardian !== 'legal_guardian' ? 'legal_guardian_only' : undefined;
}

export interface PastDecision {
  id: string;
  purpose: ConsentPurpose;
  decision: ConsentDecision;
  byGuardian: boolean;
  recordedAt: Date;
}

const inOrder = (a: PastDecision, b: PastDecision) =>
  a.recordedAt.getTime() - b.recordedAt.getTime() || (a.id < b.id ? -1 : 1);

/**
 * Where one purpose stands, from every decision on every record of the person. The latest wins.
 * Only `given` permits anything.
 */
export function consentState(
  decisions: readonly PastDecision[],
  purpose: ConsentPurpose,
  dateOfBirth: string | null,
  today: string,
): ConsentState {
  const latest = decisions
    .filter((one) => one.purpose === purpose)
    .sort(inOrder)
    .at(-1);
  if (!latest) return 'not_recorded';
  if (latest.decision === 'withdrawn') return 'withdrawn';
  const now = ageGroup(dateOfBirth, today);
  // A child now, but agreed by themselves: the date of birth has since been corrected.
  if (now === 'minor' && !latest.byGuardian) return 'renew';
  // Agreed for a child who has since grown up: the choice is now theirs.
  const then = ageGroup(dateOfBirth, todayInIndia(latest.recordedAt));
  if (now === 'adult' && then === 'minor') return 'renew';
  return 'given';
}
