import { v7 } from 'uuid';

/** UUIDv7: made on any device, offline, without clashing, and sorts by time. */
export function newId(): string {
  return v7();
}

/** The same time and bytes always give the same ID. For seed data and tests. */
export function idFrom(msecs: number, bytes: Uint8Array): string {
  return v7({ msecs, random: bytes });
}
