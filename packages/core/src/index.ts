/** Business rules, one folder per module. No framework or storage code. */
export const CORE_MODULES = [
  'identity',
  'patients',
  'scheduling',
  'queue',
  'encounters',
  'prescribing',
  'documents',
  'billing',
  'messaging',
  'inbox',
  'care-programmes',
  'pharmacy',
  'labs',
  'staff',
  'reporting',
  'growth',
  'consent',
  'interop',
] as const;

export type CoreModule = (typeof CORE_MODULES)[number];

export * from './access-matrix.ts';
export * from './audit.ts';
export * from './billing/cash.ts';
export * from './billing/expenses.ts';
export * from './billing/csv.ts';
export * from './billing/discount.ts';
export * from './billing/gst.ts';
export * from './billing/gstin.ts';
export * from './billing/number.ts';
export * from './billing/payments.ts';
export * from './billing/permissions.ts';
export * from './billing/words.ts';
export * from './billing/tally.ts';
export * from './billing/tax.ts';
export * from './consent/notices.ts';
export * from './consent/permissions.ts';
export * from './consent/rules.ts';
export * from './encounters/permissions.ts';
export * from './encounters/notes.ts';
export * from './encounters/ink.ts';
export * from './encounters/summary.ts';
export * from './vitals/growth.ts';
export * from './vitals/permissions.ts';
export * from './vitals/readings.ts';
export * from './errors.ts';
export * from './identity/permissions.ts';
export * from './identity/access.ts';
export * from './identity/rules.ts';
export * from './identity/hours.ts';
export * from './identity/setup.ts';
export * from './ids.ts';
export * from './people.ts';
export * from './prescribing/habits.ts';
export * from './prescribing/line.ts';
export * from './prescribing/medicine.ts';
export * from './prescribing/permissions.ts';
export * from './prescribing/safety.ts';
export * from './prescribing/search.ts';
export * from './prescribing/signing.ts';
export * from './certificates/permissions.ts';
export * from './certificates/rules.ts';
export * from './permissions.ts';
export * from './queue/delay.ts';
export * from './queue/permissions.ts';
export * from './queue/priority.ts';
export * from './queue/day.ts';
export * from './queue/queue.ts';
export * from './queue/screen-name.ts';
export * from './queue/wait.ts';
export * from './scheduling/permissions.ts';
export * from './scheduling/appointment.ts';
export * from './scheduling/schedule.ts';
export * from './sections.ts';
export * from './patients/age.ts';
export * from './patients/matching.ts';
export * from './patients/permissions.ts';
export * from './sync/permissions.ts';
export * from './sync/health.ts';
export * from './sync/merge.ts';
export * from './visit/permissions.ts';
export * from './visit/visit.ts';
export * from './patients/edit.ts';
export * from './accuracy/score.ts';
export * from './paper/edges.ts';
export * from './paper/image.ts';
export * from './paper/learning.ts';
export * from './paper/match.ts';
export * from './paper/offered.ts';
export * from './paper/quality.ts';
export * from './paper/reading.ts';
export * from './paper/review.ts';
export * from './paper/straighten.ts';
export {
  EDGE_RESULTS,
  GLARE_RESULTS,
  READING_FAILURES,
  REVIEW_OUTCOMES,
  type DraftField,
  type PageReview,
  SHARPNESS_RESULTS,
  type PaperDraft,
  type ReadingFailure,
} from '@clinickel/contracts';
export * from './dictation/headings.ts';
export * from './dictation/score.ts';
export * from './dictation/medicines.ts';
export * from './insurance/claim.ts';
export * from './insurance/permissions.ts';
