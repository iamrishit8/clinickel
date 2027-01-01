/** What a hub and the cloud say to each other, and how the owner lets a hub in. */
import { z } from 'zod';

export const syncChange = z.strictObject({
  table: z.string().max(64),
  key: z.record(z.string(), z.union([z.string(), z.number()])),
  deleted: z.boolean(),
  changedAt: z.iso.datetime({ offset: true }),
  data: z.record(z.string(), z.unknown()).nullable(),
});

/** `schema` is the sender's migration count: only equal servers exchange records. */
export const syncPullInput = z.strictObject({
  schema: z.int().nonnegative(),
  after: z.int().nonnegative(),
});

export const syncPullOutput = z.object({
  changes: z.array(syncChange),
  next: z.int().nonnegative(),
  more: z.boolean(),
  /** The cloud's server ID, and how far its logs go: how a hub notices a restored cloud. */
  server: z.uuid(),
  head: z.int().nonnegative(),
  logHead: z.int().nonnegative(),
  /** The cloud's clock. */
  now: z.iso.datetime(),
});

export const syncPushInput = z.strictObject({
  schema: z.int().nonnegative(),
  changes: z.array(syncChange).max(200),
  more: z.boolean(),
});

export const syncPushOutput = z.object({ held: z.int().nonnegative() });

/**
 * Audit entries travel as the database's own JSON text, never parsed on the way, so that each
 * still matches the hash its origin gave it.
 */
const logEntries = z.array(z.string()).max(200);

export const syncPullLogOutput = z.object({
  entries: logEntries,
  next: z.int().nonnegative(),
  more: z.boolean(),
});

export const syncPushLogInput = z.strictObject({
  schema: z.int().nonnegative(),
  entries: logEntries,
});

export const syncPushLogOutput = z.object({ written: z.int().nonnegative() });

/** A hub's key is `<clinic ID>.<secret>`. */
export const HUB_KEY_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

/** A hub the owner has let into the cloud. */
export interface SyncHub {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
}

/** A change from the other side that could not yet be applied. */
export interface HeldChange {
  table: string;
  /** The database's error code: what kind of obstacle, never the values. */
  errorCode: string;
  heldAt: string;
  /** Given for people on the staff only. */
  name: string | null;
}

/** How the clinic's hub is doing, or what the cloud can say about its own side. */
export interface HubHealth {
  server: 'hub' | 'cloud';
  /** The server's clock, against which the ages below are judged. */
  checkedAt: string;
  version: string;
  held: { count: number; changes: HeldChange[] };
  /** Facts about the hub computer. Null in the cloud. */
  machine: null | {
    /** Null when this hub offers no HTTPS, so no device can be set up. */
    pairing: { addresses: string[]; fingerprint: string } | null;
    backup: {
      on: boolean;
      secondPlace: boolean;
      last: { at: string; copied: boolean } | null;
    };
    /** Null when the hub was not installed with its updater. */
    update: { staged: string | null; failed: string | null } | null;
    freeBytes: number | null;
    sync: {
      on: boolean;
      lastSyncedAt: string | null;
      unsent: number;
      /** This computer's clock less the cloud's. Null until a sync has measured it. */
      clockAheadMs: number | null;
    };
  };
}

/** The device makes the secret and sends only its SHA-256, so the cloud never holds the key. */
export const addHubInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  keyHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export const revokeHubInput = z.strictObject({ hubId: z.uuid() });
