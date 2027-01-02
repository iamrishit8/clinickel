import { describe, expect, it } from 'vitest';
import { discountLimit, discountState, mostDiscount, shareDiscount } from './discount.ts';
import { billLines, billTotals } from './tax.ts';

const limits = [{ role: 'receptionist' as const, maxPercent: 10 }];

describe('discounts', () => {
  it('limits each role, and not the owner', () => {
    expect(discountLimit(['receptionist'], limits)).toBe(10);
    expect(discountLimit(['receptionist'], [])).toBe(0);
    expect(discountLimit(['pharmacist'], limits)).toBe(0);
    expect(discountLimit(['owner', 'receptionist'], limits)).toBe(100);
    expect(mostDiscount(999, 10)).toBe(99);
  });

  it('shares a discount over the lines to the paisa, never more than a line', () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
    for (let round = 0; round < 500; round += 1) {
      const amounts = Array.from({ length: 1 + random(6) }, () => random(100_000));
      const gross = amounts.reduce((sum, one) => sum + one, 0);
      const discount = random(gross + 1);
      const shares = shareDiscount(amounts, discount);
      expect(shares.reduce((sum, one) => sum + one, 0)).toBe(discount);
      shares.forEach((share, index) => {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(amounts[index] ?? 0);
      });
    }
  });

  it('taxes what is charged after the discount', () => {
    const charge = { description: 'Peel', taxCode: null, quantity: 1, gstRate: 18 as const };
    const lines = billLines([{ ...charge, unitPricePaise: 118_000 }], true, 59_000);
    expect(billTotals(lines)).toEqual({
      totalPaise: 59_000,
      taxablePaise: 50_000,
      cgstPaise: 4_500,
      sgstPaise: 4_500,
    });
    expect(lines[0]?.discountPaise).toBe(59_000);
  });

  it('says where a request stands', () => {
    expect(discountState([], false)).toBe('waiting');
    expect(discountState([{ approved: true }], false)).toBe('approved');
    expect(discountState([{ approved: true }, { approved: false }], false)).toBe('refused');
    expect(discountState([{ approved: true }], true)).toBe('billed');
  });
});
