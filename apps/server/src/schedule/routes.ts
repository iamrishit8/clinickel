/** Doctors' weeks and holidays over HTTP. The weeks are read with the rest of the clinic's setup. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { addHoliday, cancelHoliday, readHolidays, setDoctorSchedule } from './commands.ts';

export function scheduleRoutes(database: Database, auth: Auth) {
  const { routes, read, write } = apiRoutes(database, auth);

  read('/holidays', readHolidays);
  write('/set-doctor-schedule', setDoctorSchedule);
  write('/add-holiday', addHoliday);
  write('/cancel-holiday', cancelHoliday);
  return routes;
}
