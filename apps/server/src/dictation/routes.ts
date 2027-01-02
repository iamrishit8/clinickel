/** Dictation over HTTP. */
import type { SpokenReader, Transcriber } from '@clinickel/adapters';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import { requireSession } from '../auth/routes.ts';
import type { Auth } from '../auth/service.ts';
import { jsonBody } from '../http.ts';
import type { ReferenceFor } from '../prescribing/reference.ts';
import { dictationState, transcribeClip } from './clips.ts';
import { addSpokenMedicines, findSpokenMedicines } from './medicines.ts';

export function dictationRoutes(
  database: Database,
  auth: Auth,
  referenceFor: ReferenceFor,
  transcriber?: Transcriber,
  reader?: SpokenReader,
) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/state', dictationState(transcriber, reader));
  write('/add-medicines', addSpokenMedicines);
  // A draft answered and not kept, so not a `write` either.
  routes.post('/medicines', async (c) => {
    const { actor } = await requireSession(c, auth);
    const request = { actor, input: await jsonBody(c), requestId: c.get('requestId') };
    return c.json(await findSpokenMedicines(database, reader, referenceFor, request));
  });
  // Not a `write`: the words are answered, never saved, so there is nothing to replay.
  routes.post('/transcribe', async (c) => {
    const { actor } = await requireSession(c, auth);
    const request = { actor, input: await jsonBody(c), requestId: c.get('requestId') };
    return c.json(await transcribeClip(database, transcriber, request));
  });
  return routes;
}
