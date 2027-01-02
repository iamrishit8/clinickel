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
  branches: { id: string; name: string; gstin: string | null }[];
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
  document: BillDocument;
  lines: BillLine[];
  sheet: BillSheet;
  issuedBy: string | null;
}

export interface Bills {
  today: string;
  bills: Bill[];
}

export type SaveServiceInput = z.infer<typeof saveServiceInput>;
