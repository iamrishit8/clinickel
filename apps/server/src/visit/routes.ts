/**
 * The public pages' API. Nobody is signed in, so the clinic comes from the address the patient
 * followed, and everything is done as the system: only what these routes do can be done.
 */
import {
  visitBookInput,
  visitClinicInput,
  visitCodeInput,
  visitVerifyInput,
  type PublicSite,
} from '@clinickel/contracts';
import {
  AppError,
  authorise,
  momentInIndia,
  publicDates,
  QUEUE_PERMISSIONS,
  type Actor,
} from '@clinickel/core';
import type { Database } from '@clinickel/db';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { requireSession } from '../auth/routes.ts';
import type { Auth } from '../auth/service.ts';
import { verifyCertificate } from '../certificates/queries.ts';
import { jsonBody } from '../http.ts';
import { execute, query, type Query } from '../pipeline/command.ts';
import { parseInput } from '../validate.ts';
import { bookOnline } from './commands.ts';
import type { PhoneProof } from './phone.ts';
import { readVisit, readVisitClinic, readVisitSlots } from './queries.ts';

const system = (clinicId: string): Actor => ({ kind: 'system', clinicId });

export function visitRoutes(database: Database, phones: PhoneProof) {
  const routes = new Hono<AppEnv>();

  // All are posts: the addresses of the pages, and so what they ask about, stay out of logs.
  function ask<Schema extends z.ZodType, Result>(path: string, definition: Query<Schema, Result>) {
    routes.post(path, async (c: Context<AppEnv>) => {
      const body = await jsonBody(c);
      const { clinicId } = parseInput(visitClinicInput.loose(), body);
      const request = { actor: system(clinicId), input: body, requestId: c.get('requestId') };
      return c.json((await query(database, definition, request)) as object);
    });
  }

  ask('/clinic', readVisitClinic);
  ask('/slots', readVisitSlots);
  ask('/status', readVisit);
  ask('/certificate', verifyCertificate);

  routes.post('/code', async (c) => {
    const { clinicId, phone } = parseInput(visitCodeInput, await jsonBody(c));
    const clinic = await query(database, readVisitClinic, {
      actor: system(clinicId),
      input: { clinicId },
    });
    // No page that cannot book sends a message.
    if (!clinic.branches.some((branch) => branch.doctors.length > 0)) {
      throw new AppError('forbidden', 'This clinic does not take bookings online.');
    }
    return c.json(await phones.send(clinicId, clinic.name, phone));
  });

  routes.post('/verify', async (c) => {
    const { clinicId, phone, code } = parseInput(visitVerifyInput, await jsonBody(c));
    return c.json(await phones.verify(clinicId, phone, code));
  });

  routes.post('/book', async (c) => {
    const body = await jsonBody(c);
    const input = parseInput(visitBookInput, body);
    phones.check(input.clinicId, input.phone, input.proof);
    if (!publicDates(momentInIndia(new Date()).date).includes(input.date)) {
      throw new AppError('validation_failed', 'That day cannot be booked online.');
    }
    const idempotencyKey = c.req.header('idempotency-key');
    if (!idempotencyKey) {
      throw new AppError('bad_request', 'The request could not be processed.');
    }
    const result = await execute(database, bookOnline, {
      actor: system(input.clinicId),
      input: body,
      idempotencyKey,
      requestId: c.get('requestId'),
    });
    return c.json({ result });
  });

  return routes;
}

/** Tells the signed-in staff app where the public pages are, for the codes it shows. */
export function siteRoutes(auth: Auth, url: string | null) {
  return new Hono<AppEnv>().get('/', async (c) => {
    const { actor } = await requireSession(c, auth);
    // The codes are shown where patients are given tokens.
    authorise(actor, QUEUE_PERMISSIONS.list);
    return c.json({ clinicId: actor.clinicId, url } satisfies PublicSite);
  });
}
