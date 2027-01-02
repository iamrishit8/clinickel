/**
 * UPI collection through a payment gateway: a QR code for one amount, and whether it was paid.
 * Without a gateway the clinic's own UPI ID still takes money, and a person checks it arrived.
 */
export interface UpiRequest {
  /** Our reference, unique to this request. */
  reference: string;
  upiId: string;
  payeeName: string;
  amountPaise: number;
}

export type UpiAnswer =
  /** `transactionId` is the bank's number for the payment. */
  { status: 'paid'; amountPaise: number; transactionId: string } | { status: 'unpaid' };

export interface UpiGateway {
  /** The link for the QR code. Throws where the gateway cannot be reached. */
  create(request: UpiRequest): Promise<{ link: string }>;
  /** Must answer or throw within a few seconds: a person is waiting at the counter. */
  check(reference: string): Promise<UpiAnswer>;
}
