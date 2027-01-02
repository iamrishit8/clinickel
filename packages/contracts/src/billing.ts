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

export const issueBillInput = z.strictObject({
  patientId: z.uuid(),
  branchId: z.uuid(),
  lines: z.array(billLineInput).min(1).max(MAX_BILL_LINES),
});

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
