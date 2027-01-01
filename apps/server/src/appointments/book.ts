/** What the appointment rules need to know, read inside one transaction. */
import {
  AppError,
  appointmentProblem,
  checkSlot,
  openSlots,
  schedulesInForce,
  type DoctorSchedule,
  type Holiday,
  type Moment,
} from '@clinickel/core';
import {
  appointmentsOfPatients,
  appointmentsOn,
  currentPatients,
  patientGroup,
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

interface Wanted extends Moment {
  patientId: string;
  branchId: string;
  staffId: string;
  /** The appointment being moved, which does not stand in its own way. */
  moving?: string;
  /** Online bookings are held to the session's online places. */
  by?: 'desk' | 'online';
}

/** Refuses unless the slot is free and the patient is not already booked with the doctor. */
export async function checkRoom(tx: TenantTx, wanted: Wanted, now: Moment) {
  const { patientId, branchId, staffId, date, time, moving } = wanted;
  const [person] = await currentPatients(tx, [patientId]);
  const records = person ? await patientGroup(tx, person.id) : [];
  const theirs = await appointmentsOfPatients(
    tx,
    records.map((record) => record.id),
    date,
  );
  const twice = theirs.some(
    (one) =>
      one.id !== moving &&
      one.date === date &&
      one.membershipId === staffId &&
      (one.status === 'booked' || one.status === 'attended'),
  );
  if (twice) {
    throw new AppError('conflict', 'This patient is already booked with the doctor that day.');
  }
  const taken = (await appointmentsOn(tx, branchId, date)).filter(
    (one) => one.id !== moving && one.membershipId === staffId && one.status !== 'cancelled',
  );
  const { schedules, holidays } = await readTimetable(tx, date);
  const day = { date, branchId, staffId };
  const open = openSlots(schedules, holidays, day, taken, now, wanted.by);
  checkSlot(open, { date, time }, now);
}
