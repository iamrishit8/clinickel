/** How sign-in behaves: how long things last and how many guesses are allowed. */
import type { StaffRole } from '../people.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ACCESS_LIMITS = {
  codeLastsMs: 5 * MINUTE,
  codeGuesses: 5,
  codesPerHour: 5,
  /** Between one code and the next to the same number. */
  codeGapMs: 30_000,
  pinGuesses: 5,
  secondFactorGuesses: 5,
  secondFactorLockMs: 15 * MINUTE,
  /** How long owner actions stay unlocked after the authenticator code. */
  secondFactorLastsMs: 12 * HOUR,
  sessionIdleMs: 12 * HOUR,
  sessionLastsMs: 30 * DAY,
  /** How long after proving a number on a device a PIN still works there. */
  pinDeviceLastsMs: 90 * DAY,
} as const;

/** `sentAt` are the times of earlier codes to the number. */
export function mayRequestCode(sentAt: readonly Date[], now: Date): boolean {
  const age = sentAt.map((time) => now.getTime() - time.getTime());
  return (
    age.filter((ms) => ms < HOUR).length < ACCESS_LIMITS.codesPerHour &&
    !age.some((ms) => ms < ACCESS_LIMITS.codeGapMs)
  );
}

export function isSessionLive(
  session: { startedAt: Date; lastUsedAt: Date; endedAt: Date | null },
  now: Date,
): boolean {
  return (
    !session.endedAt &&
    now.getTime() - session.lastUsedAt.getTime() < ACCESS_LIMITS.sessionIdleMs &&
    now.getTime() - session.startedAt.getTime() < ACCESS_LIMITS.sessionLastsMs
  );
}

export function isSecondFactorFresh(enteredAt: Date | null, now: Date): boolean {
  return !!enteredAt && now.getTime() - enteredAt.getTime() < ACCESS_LIMITS.secondFactorLastsMs;
}

/** An owner acts as one only after the second factor. Other roles need none. */
export function usableRoles(roles: readonly StaffRole[], secondFactorDone: boolean): StaffRole[] {
  return roles.filter((role) => role !== 'owner' || secondFactorDone);
}

/** One digit repeated, or a straight run: the first things anyone would try. */
export function isWeakPin(pin: string): boolean {
  const steps = [...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i]));
  return [0, 1, -1].some((step) => steps.every((found) => found === step));
}
