import { describe, expect, it } from 'vitest';
import {
  ACCESS_LIMITS,
  isSecondFactorFresh,
  isSessionLive,
  isWeakPin,
  mayRequestCode,
  usableRoles,
} from './access.ts';

const now = new Date('2026-06-01T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MINUTE = 60_000;

describe('codes by text', () => {
  it('leaves a gap between codes and limits them by the hour', () => {
    expect(mayRequestCode([], now)).toBe(true);
    expect(mayRequestCode([ago(ACCESS_LIMITS.codeGapMs - 1)], now)).toBe(false);
    expect(mayRequestCode([ago(MINUTE)], now)).toBe(true);
    const five = [1, 2, 3, 4, 5].map((n) => ago(n * MINUTE));
    expect(mayRequestCode(five, now)).toBe(false);
    expect(mayRequestCode(five.slice(1), now)).toBe(true);
  });
});

describe('sessions', () => {
  const session = { startedAt: ago(MINUTE), lastUsedAt: ago(MINUTE), endedAt: null };

  it('end when signed out, left idle or too old', () => {
    expect(isSessionLive(session, now)).toBe(true);
    expect(isSessionLive({ ...session, endedAt: now }, now)).toBe(false);
    expect(isSessionLive({ ...session, lastUsedAt: ago(ACCESS_LIMITS.sessionIdleMs) }, now)).toBe(
      false,
    );
    expect(isSessionLive({ ...session, startedAt: ago(ACCESS_LIMITS.sessionLastsMs) }, now)).toBe(
      false,
    );
  });
});

describe('the owner’s second factor', () => {
  it('is needed to act as owner, and only that', () => {
    expect(usableRoles(['owner', 'doctor'], false)).toEqual(['doctor']);
    expect(usableRoles(['owner', 'doctor'], true)).toEqual(['owner', 'doctor']);
    expect(usableRoles(['receptionist'], false)).toEqual(['receptionist']);
  });

  it('runs out', () => {
    expect(isSecondFactorFresh(null, now)).toBe(false);
    expect(isSecondFactorFresh(ago(MINUTE), now)).toBe(true);
    expect(isSecondFactorFresh(ago(ACCESS_LIMITS.secondFactorLastsMs), now)).toBe(false);
  });
});

it('refuses PINs that are guessed first', () => {
  for (const pin of ['0000', '1234', '987654', '7777']) expect(isWeakPin(pin), pin).toBe(true);
  for (const pin of ['2580', '1357', '4071']) expect(isWeakPin(pin), pin).toBe(false);
});
