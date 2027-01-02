/** Dictation over HTTP. */
import type { Transcriber } from '@clinickel/adapters';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import { requireSession } from '../auth/routes.ts';
import type { Auth } from '../auth/service.ts';
import { jsonBody } from '../http.ts';
import { dictationState, transcribeClip } from './clips.ts';

export function dictationRoutes(database: Database, auth: Auth, transcriber?: Transcriber) {
  const { routes, ask } = apiRoutes(database, auth);

  ask('/state', dictationState(transcriber));
  // Not a `write`: the words are answered, never saved, so there is nothing to replay.
  routes.post('/transcribe', async (c) => {
    const { actor } = await requireSession(c, auth);
    const request = { actor, input: await jsonBody(c), requestId: c.get('requestId') };
    return c.json(await transcribeClip(database, transcriber, request));
  });
  return routes;
}
