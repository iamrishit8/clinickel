import { describe, expect, it } from 'vitest';
import { cashMovement, changedSinceCount, expectedCash, needsCashReason } from './cash.ts';

describe('cash matching', () => {
  const moved = cashMovement(
    [
      { method: 'cash', amountPaise: 500, state: 'received' },
      { method: 'cash', amountPaise: 300, state: 'struck-off' },
      { method: 'upi', amountPaise: 900, state: 'received' },
      { method: 'card', amountPaise: 700, state: 'received' },
    ],
    [
      { method: 'cash', amountPaise: 100 },
      { method: 'upi', amountPaise: 50 },
    ],
  );

  it('counts only cash that moved', () => {
    expect(moved).toEqual({ receivedPaise: 500, returnedPaise: 100 });
    expect(expectedCash(1000, moved)).toBe(1400);
  });

  it('asks why for any difference, and not where nothing is expected', () => {
    expect(needsCashReason(1400, 1400)).toBe(false);
    expect(needsCashReason(1400, 1399)).toBe(true);
    expect(needsCashReason(1400, 1401)).toBe(true);
    expect(needsCashReason(null, 5)).toBe(false);
  });

  it('notices that the ledgers changed after a count', () => {
    const count = { openingPaise: 1000, ...moved };
    expect(changedSinceCount(count, { ...count })).toBe(false);
    expect(changedSinceCount(count, { ...count, receivedPaise: 0 })).toBe(true);
    expect(changedSinceCount(count, { ...count, openingPaise: 0 })).toBe(true);
  });
});
