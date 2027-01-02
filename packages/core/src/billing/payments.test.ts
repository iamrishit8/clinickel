import { describe, expect, it } from 'vitest';
import {
  billStanding,
  isUpiId,
  looksLikeCardNumber,
  mayBeStruckOff,
  moneyHeld,
  refundable,
  refusePayment,
  upiLink,
} from './payments.ts';

const paid = (amountPaise: number, state = 'received' as const) => ({ amountPaise, state });

describe('payments', () => {
  it('adds up what is paid, leaving out money that never arrived', () => {
    expect(
      billStanding(
        1_000,
        [
          paid(300),
          { amountPaise: 200, state: 'to-verify' },
          { amountPaise: 400, state: 'not-received' },
        ],
        100,
      ),
    ).toEqual({
      paidPaise: 600,
      advanceUsedPaise: 100,
      toVerifyPaise: 200,
      duePaise: 400,
      overpaidPaise: 0,
    });
    expect(billStanding(500, [paid(500), paid(500)], 0)).toMatchObject({
      duePaise: 0,
      overpaidPaise: 500,
    });
  });

  it('holds advance and anything paid over until it is used or given back', () => {
    expect(
      moneyHeld({
        advances: [
          paid(5_000),
          { amountPaise: 900, state: 'not-received' },
          { amountPaise: 700, state: 'struck-off' },
        ],
        usedPaise: 1_200,
        overpaidPaise: 400,
        refundedPaise: 1_000,
      }),
    ).toBe(3_200);
    expect(refundable(3_200, 200)).toBe(3_000);
    expect(refundable(100, 200)).toBe(0);
  });

  it('owes nothing on a cancelled bill, and holds what was paid on it', () => {
    expect(billStanding(1_000, [paid(300)], 100, true)).toMatchObject({
      duePaise: 0,
      overpaidPaise: 400,
    });
  });

  it('lets only a payment entered by hand be struck off', () => {
    const entry = { method: 'cash', toVerify: false, state: 'received' } as const;
    expect(mayBeStruckOff(entry)).toBe(true);
    expect(mayBeStruckOff({ ...entry, method: 'upi', toVerify: true })).toBe(true);
    // The gateway saw this money arrive.
    expect(mayBeStruckOff({ ...entry, method: 'upi' })).toBe(false);
    expect(mayBeStruckOff({ ...entry, state: 'struck-off' })).toBe(false);
  });

  it('takes no more than is due or held', () => {
    const ask = (partsPaise: number[], fromAdvancePaise = 0, duePaise: number | null = 1_000) =>
      refusePayment({
        partsPaise,
        fromAdvancePaise,
        duePaise: duePaise ?? undefined,
        heldPaise: 300,
      });
    expect(ask([600, 100], 300)).toBeUndefined();
    expect(ask([])).toBe('nothing');
    expect(ask([900, 101])).toBe('over-due');
    expect(ask([], 301)).toBe('over-advance');
    expect(ask([50_000], 0, null)).toBeUndefined();
    expect(ask([], 100, null)).toBe('advance-without-bill');
  });

  it('writes a UPI link with the amount in rupees', () => {
    expect(
      upiLink({
        upiId: 'clinic.desk@example',
        payeeName: 'A & B Clinic',
        amountPaise: 12_305,
        reference: 'CK1',
      }),
    ).toBe('upi://pay?pa=clinic.desk@example&pn=A%20%26%20B%20Clinic&am=123.05&cu=INR&tr=CK1');
    expect(isUpiId('clinic.desk@example')).toBe(true);
    for (const bad of ['clinic', 'a@b', 'x y@bank', '@bank']) expect(isUpiId(bad)).toBe(false);
  });

  it('knows a card number from a slip number', () => {
    expect(looksLikeCardNumber('4111 1111 1111 1111')).toBe(true);
    expect(looksLikeCardNumber('412233445566')).toBe(false);
  });
});
