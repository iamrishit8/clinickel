/**
 * Money taken and where it went. Nothing here is a running balance: what is paid, due or held in
 * advance is always added up from the entries, so that two servers' entries can simply be summed.
 */
import type { PaymentState, UpiLinkParts } from '@clinickel/contracts';

export type { PaymentMethod, PaymentState } from '@clinickel/contracts';

export interface MoneyEntry {
  amountPaise: number;
  state: PaymentState;
}

/** Money said not to have arrived counts for nothing; money still to verify counts. */
const counted = (entries: readonly MoneyEntry[]) =>
  entries.reduce((sum, one) => sum + (one.state === 'not-received' ? 0 : one.amountPaise), 0);

/** Where one bill stands, from the money paid to it and the advance used on it. */
export function billStanding(
  totalPaise: number,
  payments: readonly MoneyEntry[],
  advanceUsedPaise: number,
) {
  const paidPaise = counted(payments) + advanceUsedPaise;
  return {
    paidPaise,
    advanceUsedPaise,
    toVerifyPaise: counted(payments.filter((one) => one.state === 'to-verify')),
    duePaise: Math.max(totalPaise - paidPaise, 0),
    /** Only where two servers each took payment without knowing of the other's. */
    overpaidPaise: Math.max(paidPaise - totalPaise, 0),
  };
}

/** Advance paid in, less advance used. Below zero only after two servers each used it. */
export const advanceHeld = (advances: readonly MoneyEntry[], usedPaise: number) =>
  counted(advances) - usedPaise;

export type PaymentRefusal = 'nothing' | 'over-due' | 'over-advance' | 'advance-without-bill';

/** Whether this much may be taken. `duePaise` is absent where the money is an advance. */
export function refusePayment({
  partsPaise,
  fromAdvancePaise,
  duePaise,
  heldPaise,
}: {
  partsPaise: readonly number[];
  fromAdvancePaise: number;
  duePaise?: number | undefined;
  heldPaise: number;
}): PaymentRefusal | undefined {
  const total = partsPaise.reduce((sum, one) => sum + one, fromAdvancePaise);
  if (total <= 0) return 'nothing';
  if (duePaise === undefined) return fromAdvancePaise > 0 ? 'advance-without-bill' : undefined;
  if (fromAdvancePaise > Math.max(heldPaise, 0)) return 'over-advance';
  return total > duePaise ? 'over-due' : undefined;
}

/** A UPI ID: a name, `@`, and the bank or app that holds it. */
export const isUpiId = (text: string) =>
  /^[a-zA-Z0-9._-]{2,100}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(text);

/** The link a UPI app reads from a QR code, with the amount already filled in (NPCI's format). */
export function upiLink({ upiId, payeeName, amountPaise, reference }: UpiLinkParts): string {
  const fields = {
    pa: upiId,
    pn: payeeName,
    am: (amountPaise / 100).toFixed(2),
    cu: 'INR',
    tr: reference,
  };
  const query = Object.entries(fields)
    .map(([name, value]) => `${name}=${encodeURIComponent(value).replaceAll('%40', '@')}`)
    .join('&');
  return `upi://pay?${query}`;
}

/** A slip or transaction number must never be a card's own number. */
export const looksLikeCardNumber = (text: string) => /\d{13,}/.test(text.replace(/[\s-]/g, ''));
