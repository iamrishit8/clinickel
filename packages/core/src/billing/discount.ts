/**
 * Discounts. Each role that raises bills may give up to a share of the bill on its own; more needs
 * the owner. A role with no limit set may give none.
 */
import type { DiscountRole, DiscountState } from '@clinickel/contracts';
import type { StaffRole } from '../people.ts';

export type { BillLineInput, DiscountRole } from '@clinickel/contracts';

export interface DiscountLimit {
  role: DiscountRole;
  maxPercent: number;
}

/** The most this person may take off without approval, as a percent of the bill. */
export function discountLimit(
  roles: readonly StaffRole[],
  limits: readonly DiscountLimit[],
): number {
  if (roles.includes('owner')) return 100;
  const own = limits.filter((one) => roles.includes(one.role)).map((one) => one.maxPercent);
  return Math.max(0, ...own);
}

/** Rounded down, so the limit is never passed by a paisa. */
export const mostDiscount = (grossPaise: number, percent: number) =>
  Math.floor((grossPaise * percent) / 100);

/**
 * Each line's share in proportion to its amount, in whole paise adding up to exactly the discount.
 * The discount must not be more than the amounts together.
 */
export function shareDiscount(amounts: readonly number[], discountPaise: number): number[] {
  const gross = amounts.reduce((sum, one) => sum + one, 0);
  if (discountPaise === 0 || gross === 0) return amounts.map(() => 0);
  let runningAmount = 0;
  let shared = 0;
  // Rounding the running total keeps each share within its line.
  return amounts.map((amount) => {
    runningAmount += amount;
    const upTo = Number((BigInt(runningAmount) * BigInt(discountPaise)) / BigInt(gross));
    const share = upTo - shared;
    shared = upTo;
    return share;
  });
}

/** Where a request stands. A refusal stands even if the other server's copy was approved. */
export function discountState(
  decisions: readonly { approved: boolean }[],
  billed: boolean,
): DiscountState {
  if (billed) return 'billed';
  if (decisions.length === 0) return 'waiting';
  return decisions.every((one) => one.approved) ? 'approved' : 'refused';
}
