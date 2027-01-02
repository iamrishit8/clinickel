/**
 * The only way the server changes clinic data. Validate, authorise, apply, audit,
 * queue the consequences and remember the request: all in one transaction, so
 * either everything is saved or nothing is.
 */
import { createHash } from 'node:crypto';
import { AppError, authorise, type Actor, type Permission } from '@clinickel/core';
import {
  appendAudit,
  claimIdempotencyKey,
  insertOutboxEvent,
  saveIdempotentResult,
  type Database,
  type NewAuditEntry,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { parseInput } from '../validate.ts';

/** For work that only a signed-in member of staff is permitted to reach. */
export function staffOf(actor: Actor) {
  if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
  return actor;
}

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** One record that was changed or looked at. */
export interface AuditedRecord {
  entityType: string;
  entityId: string;
  before?: Json;
  after?: Json;
}

export interface NewEvent {
  /** `subject.happened`, such as `patient.registered`. */
  type: string;
  payload: Json;
}

interface Context<Input> {
  tx: TenantTx;
  actor: Actor;
  input: Input;
}

export interface Command<Schema extends z.ZodType, Result extends Json> {
  permission: Permission;
  input: Schema;
  run(context: Context<z.output<Schema>>): Promise<{
    result: Result;
    /** A change that nothing records is not allowed. */
    audit: [AuditedRecord, ...AuditedRecord[]];
    events?: NewEvent[];
  }>;
}

export interface Query<Schema extends z.ZodType, Result> {
  permission: Permission;
  input: Schema;
  run(context: Context<z.output<Schema>>): Promise<{
    result: Result;
    /** Patient records that were shown. Empty only when none were. */
    viewed: AuditedRecord[];
  }>;
}

export const defineCommand = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
) => command;

export const defineQuery = <Schema extends z.ZodType, Result>(query: Query<Schema, Result>) =>
  query;

export interface Request {
  actor: Actor;
  input: unknown;
  requestId?: string;
}

export interface CommandRequest extends Request {
  /**
   * A UUID the device makes once per intended write and repeats on every retry.
   * Every write that comes from a device must carry one.
   */
  idempotencyKey?: string;
}

const actorId = (actor: Actor) => (actor.kind === 'staff' ? actor.staffId : null);

const auditEntries = (
  records: AuditedRecord[],
  { actor, requestId }: Request,
  action: string,
): NewAuditEntry[] =>
  records.map((record) => ({
    ...record,
    action,
    clinicId: actor.clinicId,
    actorKind: actor.kind,
    actorId: actorId(actor),
    requestId: requestId ?? null,
  }));

/** The same value gives the same text, whatever order its keys were written in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

export async function execute<Schema extends z.ZodType, Result extends Json>(
  database: Database,
  command: Command<Schema, Result>,
  request: CommandRequest,
): Promise<Result> {
  const { actor, idempotencyKey } = request;
  const { action } = command.permission;
  // Before looking at the input, so that a refused caller learns nothing about it.
  authorise(actor, command.permission);
  const input = parseInput(command.input, request.input);
  const key = parseInput(z.uuid().optional(), idempotencyKey);

  return database.withTenant(actor.clinicId, async (tx) => {
    if (key) {
      const requestHash = createHash('sha256')
        .update(canonical(input ?? null))
        .digest('hex');
      const earlier = await claimIdempotencyKey(tx, {
        clinicId: actor.clinicId,
        key,
        action,
        actorId: actorId(actor),
        requestHash,
      });
      if (earlier) {
        const same =
          earlier.action === action &&
          earlier.actorId === actorId(actor) &&
          earlier.requestHash === requestHash;
        if (!same) {
          throw new AppError('conflict', 'This request key was already used for something else.');
        }
        return earlier.result as Result;
      }
    }

    const outcome = await command.run({ tx, actor, input });
    for (const { type, payload } of outcome.events ?? []) {
      const clinicId = actor.clinicId;
      const eventId = await insertOutboxEvent(tx, { clinicId, type, payload });
      await database.jobs.enqueueOutbox(tx, { clinicId, eventId });
    }
    // The same shape whether answered now or replayed from what was saved.
    const result = JSON.parse(JSON.stringify(outcome.result)) as Result;
    if (key) await saveIdempotentResult(tx, key, result);
    // Last: it holds the clinic's audit lock until the transaction ends.
    await appendAudit(tx, auditEntries(outcome.audit, request, action));
    return result;
  });
}

/** Reads that show patient records, recording who saw them. */
export async function query<Schema extends z.ZodType, Result>(
  database: Database,
  definition: Query<Schema, Result>,
  request: Request,
): Promise<Result> {
  const { actor } = request;
  authorise(actor, definition.permission);
  const input = parseInput(definition.input, request.input);
  return database.withTenant(actor.clinicId, async (tx) => {
    const { result, viewed } = await definition.run({ tx, actor, input });
    await appendAudit(tx, auditEntries(viewed, request, definition.permission.action));
    return result;
  });
}
