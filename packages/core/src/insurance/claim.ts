/**
 * Insurance claims for outpatient bills: what may follow what, and what each step needs. Nothing
 * here says whether an insurer will pay: only they know that.
 */
import type { ClaimStatus, PolicyCover } from '@clinickel/contracts';

export { CLAIM_STATUSES, HOLDER_RELATIONS } from '@clinickel/contracts';
export type { ClaimPolicy, ClaimStatus, HolderRelation, PolicyCover } from '@clinickel/contracts';

const NEXT: Record<ClaimStatus, readonly ClaimStatus[]> = {
  prepared: ['submitted', 'withdrawn'],
  submitted: ['query', 'approved', 'rejected', 'withdrawn'],
  query: ['submitted', 'approved', 'rejected', 'withdrawn'],
  approved: ['paid', 'query', 'withdrawn'],
  // Sent again on appeal.
  rejected: ['submitted', 'withdrawn'],
  // The two below put right a status entered by mistake, and say why.
  paid: ['approved'],
  withdrawn: ['prepared'],
};

export const nextStatuses = (status: ClaimStatus) => NEXT[status];

/** Whether the claim still holds its bills, so that they cannot be claimed a second time. */
export const holdsBills = (status: ClaimStatus) => status !== 'rejected' && status !== 'withdrawn';

export const needsClaimAmount = (status: ClaimStatus) => status === 'approved' || status === 'paid';

export function needsClaimNote(from: ClaimStatus, to: ClaimStatus) {
  if (to === 'query' || to === 'rejected') return true;
  return from === 'paid' || from === 'withdrawn' || from === 'rejected';
}

/** Whether a bill's day falls in the policy's dates. Without both dates it cannot be said. */
export function policyCover(
  { validFrom, validTo }: { validFrom: string | null; validTo: string | null },
  date: string,
): PolicyCover {
  if ((validFrom && date < validFrom) || (validTo && date > validTo)) return 'outside';
  return validFrom && validTo ? 'inside' : 'not_checked';
}
