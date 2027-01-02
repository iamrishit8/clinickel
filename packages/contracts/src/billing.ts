/** The price list, GST registrations and bills. */
import { z } from 'zod';

export const SERVICE_KINDS = ['consultation', 'procedure', 'test', 'other'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

/** Percent. An item with no rate is exempt from GST, which is not the same as 0%. */
export const GST_RATES = [0, 5, 18, 40] as const;
export type GstRate = (typeof GST_RATES)[number];

export const MAX_SERVICE_NAME = 100;
/** Ten lakh rupees: far above any clinic's item, so a slip of the finger is caught. */
export const MAX_PRICE_PAISE = 100_000_000;
export const MAX_QUANTITY = 99;
export const MAX_BILL_LINES = 30;
/** One crore rupees for a whole bill, which also keeps totals within what is stored. */
export const MAX_BILL_PAISE = 1_000_000_000;

const price = z.int().min(0).max(MAX_PRICE_PAISE);
const quantity = z.int().min(1).max(MAX_QUANTITY);

export const saveServiceInput = z.strictObject({
  /** Absent to add one. */
  serviceId: z.uuid().optional(),
  name: z.string().trim().min(2).max(MAX_SERVICE_NAME),
  kind: z.enum(SERVICE_KINDS),
  /** What the patient pays, any GST included. */
  pricePaise: price,
  gstRate: z.literal(GST_RATES).nullable(),
  /** The SAC or HSN code printed on the bill. */
  taxCode: z
    .string()
    .trim()
    .regex(/^(\d{4}|\d{6}|\d{8})$/)
    .nullable(),
  active: z.boolean(),
});

export const setGstinInput = z.strictObject({
  branchId: z.uuid(),
  /** Null where the branch is not registered for GST. Its check digit is tested by the rules. */
  gstin: z.string().trim().toUpperCase().length(15).nullable(),
});

/**
 * A line names what is charged for; the price and tax come from the clinic's own lists. The price
 * the screen showed is sent so that a change in between is caught, never billed silently.
 */
export const billLineInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('service'),
    serviceId: z.uuid(),
    quantity,
    pricePaise: price,
  }),
  z.strictObject({
    kind: z.literal('consultation'),
    doctorId: z.uuid(),
    followUp: z.boolean(),
    quantity,
    pricePaise: price,
  }),
]);
export type BillLineInput = z.infer<typeof billLineInput>;

export const MAX_DISCOUNT_REASON = 200;

/** Taken off the whole bill, in paise, and why. */
export const discountInput = z.strictObject({
  paise: z.int().min(1).max(MAX_BILL_PAISE),
  reason: z.string().trim().min(3).max(MAX_DISCOUNT_REASON),
});
export type DiscountInput = z.infer<typeof discountInput>;

export const issueBillInput = z.strictObject({
  patientId: z.uuid(),
  branchId: z.uuid(),
  lines: z.array(billLineInput).min(1).max(MAX_BILL_LINES),
  /** Only within the asker's own limit; anything more needs the owner's approval. */
  discount: discountInput.optional(),
});

/** Roles that raise bills and have a discount limit. The owner has none. */
export const DISCOUNT_ROLES = ['receptionist'] as const;
export type DiscountRole = (typeof DISCOUNT_ROLES)[number];

export const setDiscountLimitInput = z.strictObject({
  role: z.enum(DISCOUNT_ROLES),
  /** Percent of the bill before discount. */
  maxPercent: z.int().min(0).max(100),
});

/** A bill with a discount over the asker's limit, put to the owner. */
export const askDiscountInput = issueBillInput.required({ discount: true });
export const decideDiscountInput = z.strictObject({ requestId: z.uuid(), approve: z.boolean() });
export const issueApprovedBillInput = z.strictObject({ requestId: z.uuid() });

export type DiscountState = 'waiting' | 'approved' | 'refused' | 'billed';

export interface DiscountRequest {
  id: string;
  patientId: string;
  patientName: string;
  items: string[];
  /** The bill before the discount. */
  grossPaise: number;
  discountPaise: number;
  reason: string;
  askedBy: string | null;
  askedAt: string;
  state: DiscountState;
  decidedBy: string | null;
  billNumber: string | null;
}

export interface DiscountRequests {
  /** Today's, newest first. An approval lasts until the day ends. */
  requests: DiscountRequest[];
}

/** Counts only, so that it may be asked often and shows nothing about a patient. */
export interface DiscountsWaiting {
  waiting: number;
  approved: number;
  refused: number;
  billed: number;
}

export const PAYMENT_METHODS = ['cash', 'upi', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * `to-verify`: UPI money nobody has yet seen arrive. `struck-off`: entered by mistake, so no money
 * moved.
 */
export type PaymentState = 'received' | 'to-verify' | 'not-received' | 'struck-off';

export const MAX_PAYMENT_REFERENCE = 40;

const amount = z.int().min(1).max(MAX_BILL_PAISE);

export const paymentPartInput = z.strictObject({
  method: z.enum(PAYMENT_METHODS),
  amountPaise: amount,
  /** A UPI transaction number or a card slip number. Never a card number. */
  reference: z.string().trim().min(1).max(MAX_PAYMENT_REFERENCE).optional(),
  /** The reference in the QR code shown, so that the gateway can be asked about it. */
  upiRequest: z
    .string()
    .regex(/^CK[0-9A-F]{20}$/)
    .optional(),
});
export type PaymentPartInput = z.infer<typeof paymentPartInput>;

export const takePaymentInput = z.strictObject({
  patientId: z.uuid(),
  branchId: z.uuid(),
  /** Absent: the money is an advance, held for later bills. */
  billId: z.uuid().optional(),
  /** One for each way of paying: a split payment has several. */
  parts: z.array(paymentPartInput).max(5),
  fromAdvancePaise: z.int().min(0).max(MAX_BILL_PAISE),
});

export const checkPaymentInput = z.strictObject({
  paymentId: z.uuid(),
  received: z.boolean(),
});

export const MAX_MONEY_REASON = 200;
/** Why a bill was cancelled, money given back or an entry struck off. */
const reason = z.string().trim().min(3).max(MAX_MONEY_REASON);

/** Cancels the whole bill by a credit note. The bill itself stays as it was. */
export const cancelBillInput = z.strictObject({ billId: z.uuid(), reason });

/** Money held for the patient, given back to them. */
export const refundInput = z.strictObject({
  patientId: z.uuid(),
  branchId: z.uuid(),
  method: z.enum(PAYMENT_METHODS),
  amountPaise: amount,
  /** A UPI transaction number or a card slip number. Never a card number. */
  reference: z.string().trim().min(1).max(MAX_PAYMENT_REFERENCE).optional(),
  reason,
});

/** A payment entered by mistake. */
export const strikePaymentInput = z.strictObject({ paymentId: z.uuid(), reason });

export const upiQrInput = z.strictObject({ branchId: z.uuid(), amountPaise: amount });
export const upiStatusInput = z.strictObject({
  upiRequest: z.string().regex(/^CK[0-9A-F]{20}$/),
  amountPaise: amount,
});

export const setUpiIdInput = z.strictObject({
  branchId: z.uuid(),
  /** Null where the branch takes no UPI. Its shape is tested by the rules. */
  upiId: z.string().trim().max(170).nullable(),
});

export interface UpiLinkParts {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  reference: string;
}

export interface UpiQr {
  upiRequest: string;
  /** What the QR code holds. */
  link: string;
  /** False: no gateway can say whether the money arrived, so someone must look. */
  confirms: boolean;
}

export type UpiStatus = 'paid' | 'unpaid' | 'unknown';

export interface Payment {
  id: string;
  patientId: string;
  patientName: string | null;
  /** Null: an advance. */
  billId: string | null;
  billNumber: string | null;
  method: PaymentMethod;
  amountPaise: number;
  reference: string | null;
  state: PaymentState;
  date: string;
  receivedAt: string;
  receivedBy: string | null;
  /** It was entered by hand, so it may be struck off as a mistake. */
  mayStrike: boolean;
  /** Why it was struck off. */
  struckReason: string | null;
}

/** Money given back. */
export interface Refund {
  id: string;
  patientId: string;
  patientName: string | null;
  method: PaymentMethod;
  amountPaise: number;
  reference: string | null;
  reason: string;
  date: string;
  refundedAt: string;
  refundedBy: string | null;
}

export interface CreditNote {
  number: string;
  date: string;
  issuedAt: string;
  reason: string;
  issuedBy: string | null;
}

export interface BillStanding {
  paidPaise: number;
  advanceUsedPaise: number;
  toVerifyPaise: number;
  duePaise: number;
  overpaidPaise: number;
}

export const billsOnInput = z.strictObject({ date: z.iso.date().optional() });

export interface Service {
  id: string;
  name: string;
  kind: ServiceKind;
  pricePaise: number;
  gstRate: GstRate | null;
  taxCode: string | null;
  active: boolean;
}

export interface PriceList {
  today: string;
  services: Service[];
  /** Doctors with fees set, from the clinic's setup. Consultations are exempt from GST. */
  /** How large a discount the person asking may give without approval, in percent. */
  discountLimitPercent: number;
  discountLimits: { role: DiscountRole; maxPercent: number }[];
  consultations: {
    doctorId: string;
    name: string;
    consultationFeePaise: number;
    followUpFeePaise: number;
  }[];
  /** Open branches the person asking works at. */
  branches: { id: string; name: string; gstin: string | null; upiId: string | null }[];
}

/** One line as billed, with the tax inside its amount. */
export interface BillLine {
  description: string;
  taxCode: string | null;
  quantity: number;
  unitPricePaise: number;
  /** Null: no GST on this line. */
  gstRate: GstRate | null;
  /** This line's share of a discount on the bill; absent when there was none. */
  discountPaise?: number;
  /** What is charged: quantity × price, less the discount. */
  amountPaise: number;
  /** The amount less its tax. */
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

/**
 * What the paper must call itself. `bill` is from a branch with no GST registration, and
 * `invoice-cum-bill-of-supply` holds both taxed and untaxed items.
 */
export type BillDocument = 'bill' | 'bill-of-supply' | 'tax-invoice' | 'invoice-cum-bill-of-supply';

export interface BillTotals {
  totalPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

/** The clinic, branch and patient as they stood at issue. */
export interface BillSheet {
  clinicName: string;
  branch: {
    name: string;
    address: string;
    city: string;
    state: string;
    pinCode: string;
    phone: string;
  };
  gstin: string | null;
  patientName: string;
}

export interface Bill extends BillTotals {
  id: string;
  number: string;
  /** The day it was issued, in India. */
  date: string;
  issuedAt: string;
  patientId: string;
  branchId: string;
  document: BillDocument;
  lines: BillLine[];
  sheet: BillSheet;
  issuedBy: string | null;
  discountPaise: number;
  discountReason: string | null;
  /** The owner who approved it, where it needed approval. */
  discountApprovedBy: string | null;
  standing: BillStanding;
  payments: Payment[];
  /** Present when the bill has been cancelled. */
  creditNote: CreditNote | null;
}

export interface Bills {
  today: string;
  bills: Bill[];
}

export interface DayBills extends Bills {
  /** Money taken that day by method, advances included and money not received left out. */
  collected: Record<PaymentMethod, number>;
  /** Every UPI payment still to verify, whatever its day. */
  toVerify: Payment[];
  /** Money given back that day. */
  refunds: Refund[];
}

export interface PatientBills extends Bills {
  /** Money held for the patient: advance, and anything paid over on bills. */
  advanceHeldPaise: number;
  /** How much of it may be given back now. */
  refundablePaise: number;
  advances: Payment[];
  refunds: Refund[];
}

/** Bills with money still to pay, oldest first. `bills` holds at most the oldest few hundred. */
export interface Dues extends Bills {
  count: number;
  totalDuePaise: number;
}

export type SaveServiceInput = z.infer<typeof saveServiceInput>;

const cash = z.int().min(0).max(MAX_BILL_PAISE);

export const cashOnInput = z.strictObject({ date: z.iso.date().optional() });

/** The cash in the drawer at the start of today, before any of today's money. */
export const openCashInput = z.strictObject({
  branchId: z.uuid(),
  openingPaise: cash,
  /** Needed where it is not what the last count left. */
  reason: reason.optional(),
});

/** The cash counted in the drawer today. */
export const countCashInput = z.strictObject({
  branchId: z.uuid(),
  countedPaise: cash,
  /** What the screen showed as expected, so that a difference is explained against that. */
  expectedPaise: z.int(),
  /** Needed where the count differs from it. */
  reason: reason.optional(),
});

export interface CashOpening {
  openingPaise: number;
  /** What the last count left, where there was one. */
  carriedPaise: number | null;
  reason: string | null;
  recordedBy: string | null;
  recordedAt: string;
}

export interface CashCount {
  id: string;
  branchId: string;
  date: string;
  openingPaise: number;
  receivedPaise: number;
  returnedPaise: number;
  paidOutPaise: number;
  expectedPaise: number;
  countedPaise: number;
  /** Counted less expected: below zero is cash short. */
  differencePaise: number;
  reason: string | null;
  countedBy: string | null;
  countedAt: string;
}

export interface CashDrawer {
  branchId: string;
  name: string;
  opening: CashOpening | null;
  /** What an opening recorded now should be. Null where the drawer was never counted. */
  carriedPaise: number | null;
  receivedPaise: number;
  returnedPaise: number;
  paidOutPaise: number;
  /** What was paid out of the drawer that day, latest first. */
  paidOut: { id: string; description: string; amountPaise: number; paidBy: string | null }[];
  /** Null until the opening is recorded. */
  expectedPaise: number | null;
  /** That day's, latest first. The first one stands. */
  counts: CashCount[];
  /** Money or the opening changed after the standing count. */
  changedSinceCount: boolean;
}

export interface CashDay {
  today: string;
  date: string;
  /** One for each branch the person works at. */
  drawers: CashDrawer[];
  /** The standing count of each earlier day lately counted, latest first. */
  earlier: CashCount[];
}

export type OpenCashInput = z.infer<typeof openCashInput>;
export type CountCashInput = z.infer<typeof countCashInput>;
