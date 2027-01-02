/**
 * Money taken and where it went. Nothing here is a running balance: what is paid, due or held in
 * advance is always added up from the entries, so that two servers' entries can simply be summed.
 */
import type { PaymentMethod, PaymentState, UpiLinkParts } from '@clinickel/contracts';

export type { PaymentMethod, PaymentState } from '@clinickel/contracts';

export interface MoneyEntry {
  amountPaise: number;
  state: PaymentState;
}

/**
 * Money said not to have arrived, or entered by mistake, counts for nothing; money still to verify
 * counts.
 */
export const countsAsMoney = (state: PaymentState) =>
  state !== 'not-received' && state !== 'struck-off';

const counted = (entries: readonly MoneyEntry[]) =>
  entries.reduce((sum, one) => sum + (countsAsMoney(one.state) ? one.amountPaise : 0), 0);

/**
 * Where one bill stands, from the money paid to it and the advance used on it. A bill cancelled by
 * a credit note charges nothing, so all that was paid on it is paid over.
 */
export function billStanding(
  totalPaise: number,
  payments: readonly MoneyEntry[],
  advanceUsedPaise: number,
  cancelled = false,
) {
  const paidPaise = counted(payments) + advanceUsedPaise;
  const chargedPaise = cancelled ? 0 : totalPaise;
  return {
    paidPaise,
    advanceUsedPaise,
    toVerifyPaise: counted(payments.filter((one) => one.state === 'to-verify')),
    duePaise: Math.max(chargedPaise - paidPaise, 0),
    /**
     * Paid beyond what the bill charges: it was cancelled, or two servers each took payment. It is
     * held for the patient with their advance.
     */
    overpaidPaise: Math.max(paidPaise - chargedPaise, 0),
  };
}

/**
 * Money held for the patient: advance paid in, and anything paid over on bills, less advance used
 * and money given back. Below zero only after two servers each used or returned it.
 */
export const moneyHeld = ({
  advances,
  usedPaise,
  overpaidPaise,
  refundedPaise,
}: {
  advances: readonly MoneyEntry[];
  usedPaise: number;
  overpaidPaise: number;
  refundedPaise: number;
}) => counted(advances) + overpaidPaise - usedPaise - refundedPaise;

/** What may be given back: held money, less any of it nobody has yet seen arrive. */
export const refundable = (heldPaise: number, unverifiedPaise: number) =>
  Math.max(heldPaise - unverifiedPaise, 0);

/**
 * Whether a payment was plainly entered by hand and so can be a mistake. UPI money the gateway
 * confirmed cannot.
 */
export const mayBeStruckOff = (payment: {
  method: PaymentMethod;
  toVerify: boolean;
  state: PaymentState;
}) => countsAsMoney(payment.state) && (payment.method !== 'upi' || payment.toVerify);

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
