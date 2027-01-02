import { describe, expect, it } from 'vitest';
import { expenseStanding, isPettyCash } from './expenses.ts';

describe('expenses', () => {
  it('owes what no standing payment covers, and nothing once struck off', () => {
    const payments = [
      { amountPaise: 300, struck: null },
      { amountPaise: 500, struck: { reason: 'Twice' } },
    ];
    expect(expenseStanding(1_000, payments, false)).toEqual({ paidPaise: 300, duePaise: 700 });
    expect(expenseStanding(200, payments, false)).toEqual({ paidPaise: 300, duePaise: 0 });
    expect(expenseStanding(1_000, [], true)).toEqual({ paidPaise: 0, duePaise: 0 });
  });

  it('lets the desk record only what is paid in full from the drawer today', () => {
    const petty = {
      billDate: '2027-01-02',
      today: '2027-01-02',
      amountPaise: 100,
      payment: { method: 'cash' as const, amountPaise: 100 },
    };
    expect(isPettyCash(petty)).toBe(true);
    for (const other of [
      { vendorId: 'v' },
      { billDate: '2027-01-01' },
      { amountPaise: 200 },
      { payment: undefined },
      { payment: { method: 'bank' as const, amountPaise: 100 } },
    ]) {
      expect(isPettyCash({ ...petty, ...other })).toBe(false);
    }
  });
});
