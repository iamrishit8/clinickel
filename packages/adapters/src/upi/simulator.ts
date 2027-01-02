import type { UpiGateway, UpiRequest } from './upi.ts';

/** Pretends the patient pays `payAfterMs` after the code is made. Moves no money. */
export function createUpiSimulator({ payAfterMs = 5_000 } = {}): UpiGateway {
  const requests = new Map<string, UpiRequest & { at: number }>();
  return {
    create(request) {
      requests.set(request.reference, { ...request, at: Date.now() });
      const rupees = (request.amountPaise / 100).toFixed(2);
      return Promise.resolve({
        link: `upi://pay?pa=${request.upiId}&pn=${encodeURIComponent(request.payeeName)}&am=${rupees}&cu=INR&tr=${request.reference}`,
      });
    },
    check(reference) {
      const request = requests.get(reference);
      if (!request || Date.now() - request.at < payAfterMs) {
        return Promise.resolve({ status: 'unpaid' });
      }
      return Promise.resolve({
        status: 'paid',
        amountPaise: request.amountPaise,
        transactionId: `SIM${reference.slice(-10)}`,
      });
    },
  };
}
