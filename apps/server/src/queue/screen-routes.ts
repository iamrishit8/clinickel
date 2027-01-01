/** What a waiting-room screen asks. Nobody is signed in: the screen's secret is its proof. */
import { screenBoardInput } from '@clinickel/contracts';
import type { Database } from '@clinickel/db';
import { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { jsonBody } from '../http.ts';
import { query } from '../pipeline/command.ts';
import { parseInput } from '../validate.ts';
import { readBoard } from './screens.ts';

export function screenRoutes(database: Database) {
  // A post, so that the secret is in no address or log.
  return new Hono<AppEnv>().post('/board', async (c) => {
    const input = parseInput(screenBoardInput, await jsonBody(c));
    const request = {
      actor: { kind: 'system' as const, clinicId: input.clinicId },
      input,
      requestId: c.get('requestId'),
    };
    return c.json(await query(database, readBoard, request));
  });
}
