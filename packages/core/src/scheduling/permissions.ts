import { STAFF_ROLES } from '../people.ts';
import type { Permission } from '../permissions.ts';

export const SCHEDULE_PERMISSIONS = {
  setSchedule: { action: 'schedule.set', roles: ['owner'] },
  listHolidays: { action: 'holiday.list', roles: STAFF_ROLES },
  /** The desk hears first that a doctor is away. */
  addHoliday: { action: 'holiday.add', roles: ['owner', 'receptionist'] },
  cancelHoliday: { action: 'holiday.cancel', roles: ['owner', 'receptionist'] },
} satisfies Record<string, Permission>;
