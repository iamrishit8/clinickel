/** The clinic, its staff and its devices over HTTP. */
import { AppError } from '@clinickel/core';
import type { Database } from '@clinickel/db';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { requireSession } from '../auth/routes.ts';
import type { Auth } from '../auth/service.ts';
import { jsonBody } from '../http.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import {
  addBranch,
  addStaff,
  renameClinic,
  resetSecondFactor,
  revokeDevice,
  updateBranch,
  updateStaff,
} from './commands.ts';
import { listDevices, listStaff, readClinic } from './queries.ts';

export function identityRoutes(database: Database, auth: Auth) {
  const routes = new Hono<AppEnv>();

  const read = <Schema extends z.ZodType, Result>(
    path: string,
    definition: Query<Schema, Result>,
  ) =>
    routes.get(path, async (c) => {
      const { actor } = await requireSession(c, auth);
      const requestId = c.get('requestId');
      return c.json((await query(database, definition, { actor, input: {}, requestId })) as object);
    });

  const write = <Schema extends z.ZodType, Result extends Json>(
    path: string,
    command: Command<Schema, Result>,
  ) =>
    routes.post(path, async (c) => {
      const { actor } = await requireSession(c, auth);
      const idempotencyKey = c.req.header('idempotency-key');
      if (!idempotencyKey) {
        throw new AppError('bad_request', 'The request could not be processed.');
      }
      const result = await execute(database, command, {
        actor,
        input: await jsonBody(c),
        idempotencyKey,
        requestId: c.get('requestId'),
      });
      return c.json({ result });
    });

  read('/clinic', readClinic);
  read('/staff', listStaff);
  read('/devices', listDevices);
  write('/rename-clinic', renameClinic);
  write('/add-branch', addBranch);
  write('/update-branch', updateBranch);
  write('/add-staff', addStaff);
  write('/update-staff', updateStaff);
  write('/revoke-device', revokeDevice);
  write('/reset-second-factor', resetSecondFactor);
  return routes;
}
