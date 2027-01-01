import { STAFF_ROLES } from '../people.ts';
import type { Permission } from '../permissions.ts';

/** The appointment book holds patients' names and numbers. */
const desk = ['owner', 'doctor', 'receptionist'] as const;

export const SCHEDULE_PERMISSIONS = {
  setSchedule: { action: 'schedule.set', roles: ['owner'] },
  listHolidays: { action: 'holiday.list', roles: STAFF_ROLES },
  /** The desk hears first that a doctor is away. */
  addHoliday: { action: 'holiday.add', roles: ['owner', 'receptionist'] },
  cancelHoliday: { action: 'holiday.cancel', roles: ['owner', 'receptionist'] },
} satisfies Record<string, Permission>;

export const APPOINTMENT_PERMISSIONS = {
  list: { action: 'appointment.list', roles: desk },
  book: { action: 'appointment.book', roles: desk },
  move: { action: 'appointment.move', roles: desk },
  cancel: { action: 'appointment.cancel', roles: desk },
  /** Also takes it back. */
  noShow: { action: 'appointment.mark', roles: desk },
} satisfies Record<string, Permission>;
