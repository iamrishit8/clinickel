/** The appointment book over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import {
  bookAppointment,
  cancelAppointment,
  markAppointment,
  moveAppointment,
} from './commands.ts';
import { readDay, readPatientAppointments, readToMove } from './queries.ts';

export function appointmentRoutes(database: Database, auth: Auth) {
  const { routes, read, ask, write } = apiRoutes(database, auth);

  ask('/day', readDay);
  ask('/patient', readPatientAppointments);
  read('/to-move', readToMove);
  write('/book', bookAppointment);
  write('/move', moveAppointment);
  write('/cancel', cancelAppointment);
  write('/mark', markAppointment);
  return routes;
}
