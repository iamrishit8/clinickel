/** The day's queue over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { readDelays, tellDelay } from './delay.ts';
import { checkIn, moveToken, prioritise } from './commands.ts';
import { readQueue } from './queries.ts';
import { addScreen, readScreens, removeScreen } from './screens.ts';

export function queueRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/day', readQueue);
  write('/check-in', checkIn);
  write('/move', moveToken);
  write('/priority', prioritise);
  ask('/delays', readDelays);
  write('/tell-delay', tellDelay);
  ask('/screens', readScreens);
  write('/add-screen', addScreen);
  write('/remove-screen', removeScreen);
  return routes;
}
