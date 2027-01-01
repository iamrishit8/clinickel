import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { highestSeen, sawNumbers } from './floor.ts';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('numbers this device has seen', () => {
  it('keeps the highest for each doctor, for one day only', () => {
    expect(highestSeen('2027-01-04', 'b', 'd')).toBe(0);
    sawNumbers('2027-01-04', 'b', [
      { staffId: 'd', number: 7 },
      { staffId: 'e', number: 2 },
    ]);
    sawNumbers('2027-01-04', 'b', [{ staffId: 'd', number: 3 }]);
    expect(highestSeen('2027-01-04', 'b', 'd')).toBe(7);
    expect(highestSeen('2027-01-05', 'b', 'd')).toBe(0);

    sawNumbers('2027-01-05', 'b', [{ staffId: 'd', number: 1 }]);
    sawNumbers('2027-01-04', 'b', [{ staffId: 'd', number: 9 }]);
    expect(highestSeen('2027-01-05', 'b', 'd')).toBe(1);
  });
});
