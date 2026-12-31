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

/** The device makes the secret and sends only its SHA-256, so the cloud never holds the key. */
export const addHubInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  keyHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export const revokeHubInput = z.strictObject({ hubId: z.uuid() });
