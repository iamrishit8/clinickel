/** What the public pages may offer and say. */

/** How far ahead the public page offers times: holidays are rarely entered further out. */
export const PUBLIC_DAYS_AHEAD = 14;

/** Online bookings one phone number may have waiting, across the family that shares it. */
export const ONLINE_BOOKINGS_PER_PHONE = 4;

/** A hub asks the cloud every 15 seconds. Quiet for this long, and the cloud's copy is old. */
export const HUB_QUIET_MS = 60_000;

const DAY_MS = 86_400_000;

/** `today` and the days after it that may be booked online. */
export const publicDates = (today: string) =>
  Array.from({ length: PUBLIC_DAYS_AHEAD }, (_, index) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + index * DAY_MS).toISOString().slice(0, 10),
  );

/**
 * Whether this server's copy of the clinic's queue is current. A clinic with no hub is run here,
 * so it always is; otherwise only while a hub has been in touch lately.
 */
export function queueCopy(
  hubs: readonly { lastSeenAt: Date | null }[],
  now: Date,
): { behind: boolean; asOf: Date | null } {
  if (hubs.length === 0) return { behind: false, asOf: now };
  const heard = Math.max(0, ...hubs.map((hub) => hub.lastSeenAt?.getTime() ?? 0));
  const behind = now.getTime() - heard > HUB_QUIET_MS;
  return { behind, asOf: behind ? (heard ? new Date(heard) : null) : now };
}
