/**
 * The cloud's side of sync, called by hubs. No person is signed in: the hub's key names the clinic,
 * and row-level security keeps everything it sends or asks for inside that clinic.
 */
import { syncPullInput, syncPushInput, syncPushLogInput } from '@clinickel/contracts';
import { AppError } from '@clinickel/core';
import {
  applyChanges,
  auditEntriesAfter,
  changesAfter,
  receiveAuditEntries,
  SCHEMA_VERSION,
  serverStanding,
  SYNCED_TABLE_NAMES,
  useSyncHubKey,
  type Database,
  type SyncChange,
} from '@clinickel/db';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app.ts';
import { jsonBody } from '../http.ts';
import { parseInput } from '../validate.ts';
import { hashHubSecret, HUB_KEY_PATTERN } from './key.ts';

/** Room for a page of changes with a logo among them. */
export const MAX_SYNC_BODY = 4 * 1024 * 1024;

/** The clinic this hub belongs to. Its ID is taken from the key only once the secret matches. */
async function clinicOfHub(c: Context, database: Database): Promise<string> {
  const [, key = ''] = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '') ?? [];
  const [, clinicId, secret] = HUB_KEY_PATTERN.exec(key) ?? [];
  const hub =
    clinicId &&
    secret &&
    (await database.withTenant(clinicId, (tx) =>
      useSyncHubKey(tx, hashHubSecret(secret), new Date()),
    ));
  if (!clinicId || !hub) throw new AppError('unauthenticated', 'This hub is not allowed to sync.');
  return clinicId;
}

function checkSchema(schema: number) {
  if (schema !== SCHEMA_VERSION) {
    throw new AppError('conflict', 'The hub and the cloud are on different versions.');
  }
}

function checkTables(changes: readonly SyncChange[]) {
  if (!changes.every(({ table }) => SYNCED_TABLE_NAMES.includes(table))) {
    throw new AppError('validation_failed', 'That kind of record is not synced.');
  }
}

export function syncRoutes(database: Database) {
  return new Hono<AppEnv>()
    .post('/pull', async (c) => {
      const clinicId = await clinicOfHub(c, database);
      const { schema, after } = parseInput(syncPullInput, await jsonBody(c));
      checkSchema(schema);
      const page = await database.withTenant(clinicId, async (tx) => {
        const changes = await changesAfter(tx, { after });
        // Read after the page, so that the page can never be ahead of it.
        return { ...changes, ...(await serverStanding(tx)) };
      });
      return c.json({ ...page, now: new Date().toISOString() });
    })
    .post('/push', async (c) => {
      const clinicId = await clinicOfHub(c, database);
      const { schema, changes, more } = parseInput(syncPushInput, await jsonBody(c));
      checkSchema(schema);
      checkTables(changes);
      const { held } = await database.withTenant(clinicId, (tx) =>
        applyChanges(tx, clinicId, changes, { retryHeld: !more }),
      );
      return c.json({ held });
    })
    .post('/pull-log', async (c) => {
      const clinicId = await clinicOfHub(c, database);
      const { schema, after } = parseInput(syncPullInput, await jsonBody(c));
      checkSchema(schema);
      return c.json(await database.withTenant(clinicId, (tx) => auditEntriesAfter(tx, { after })));
    })
    .post('/push-log', async (c) => {
      const clinicId = await clinicOfHub(c, database);
      const { schema, entries } = parseInput(syncPushLogInput, await jsonBody(c));
      checkSchema(schema);
      const written = await database.withTenant(clinicId, async (tx) => {
        // A hub only sends what it wrote, so it cannot add to the cloud's own chain.
        const result = await receiveAuditEntries(tx, entries, { refuseOwn: true });
        if (result.refused > 0) {
          throw new AppError('validation_failed', 'A hub cannot send the cloud its own entries.');
        }
        return result.written;
      });
      return c.json({ written });
    });
}
