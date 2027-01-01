/** What the appointment rules need to know, read inside one transaction. */
import {
  appointmentProblem,
  schedulesInForce,
  type DoctorSchedule,
  type Holiday,
  type Moment,
} from '@clinickel/core';
import {
  listBranches,
  listDoctorSchedules,
  listHolidays,
  listMemberships,
  type AppointmentRow,
  type TenantTx,
} from '@clinickel/db';

export interface Timetable {
  /** Only those of working doctors at open branches. */
  schedules: DoctorSchedule[];
  holidays: Holiday[];
}

/** The weeks in force and the holidays ending on or after `from`. */
export async function readTimetable(tx: TenantTx, from: string): Promise<Timetable> {
  const doctors = (await listMemberships(tx)).filter(
    (member) => member.active && member.roles.includes('doctor'),
  );
  return {
    schedules: schedulesInForce(await listDoctorSchedules(tx), doctors, await listBranches(tx)),
    holidays: await listHolidays(tx, from),
  };
}

const sameDay = (a: AppointmentRow, b: AppointmentRow) =>
  a.date === b.date && a.branchId === b.branchId && a.membershipId === b.membershipId;

/** `rows` must hold everything else booked on the appointment's day. */
export function problemOf(
  { schedules, holidays }: Timetable,
  row: AppointmentRow,
  rows: readonly AppointmentRow[],
  now: Moment,
) {
  // Nothing is to be done about a day that has gone.
  if (row.status !== 'booked' || row.date < now.date) return null;
  const others = rows.filter(
    (one) => one.id !== row.id && one.status !== 'cancelled' && sameDay(one, row),
  );
  const { branchId, date, time } = row;
  const place = { branchId, staffId: row.membershipId, date, time };
  return appointmentProblem(schedules, holidays, place, others) ?? null;
}
