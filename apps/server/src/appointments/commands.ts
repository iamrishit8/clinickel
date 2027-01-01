/** Booking ahead and what happens to a booking. Run them through `execute`. */
import {
  bookAppointmentInput,
  cancelAppointmentInput,
  markAppointmentInput,
  moveAppointmentInput,
} from '@clinickel/contracts';
import {
  AppError,
  APPOINTMENT_PERMISSIONS as may,
  checkChange,
  checkSlot,
  momentInIndia,
  newId,
  openSlots,
  type AppointmentChange,
  type Moment,
} from '@clinickel/core';
import {
  appointmentsOfPatients,
  appointmentsOn,
  currentPatients,
  findAppointment,
  insertAppointment,
  patientGroup,
  updateAppointment,
  type AppointmentRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients, mustBeCurrent } from '../patients/commands.ts';
import { defineCommand, type Json } from '../pipeline/command.ts';
import { readTimetable } from './book.ts';

interface Wanted extends Moment {
  patientId: string;
  branchId: string;
  staffId: string;
  /** The appointment being moved, which does not stand in its own way. */
  moving?: string;
}

/** Refuses unless the slot is free and the patient is not already booked with the doctor. */
async function checkRoom(tx: TenantTx, wanted: Wanted, now: Moment) {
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
  const open = openSlots(schedules, holidays, { date, branchId, staffId }, taken, now);
  checkSlot(open, { date, time }, now);
}

const describe = (row: AppointmentRow): Record<string, Json> => ({
  patientId: row.patientId,
  branchId: row.branchId,
  staffId: row.membershipId,
  date: row.date,
  time: row.time,
  status: row.status,
  channel: row.channel,
  cancelReason: row.cancelReason,
});

const record = (id: string, after: Record<string, Json>, before?: Record<string, Json>) => ({
  entityType: 'appointment',
  entityId: id,
  ...(before && { before }),
  after,
});

export const bookAppointment = defineCommand({
  permission: may.book,
  input: bookAppointmentInput,
  async run({ tx, actor, input }) {
    const { patientId, branchId, staffId, date, time, channel } = input;
    // One booking at a time, so that two desks cannot take the same slot.
    await holdPatients(tx);
    await mustBeCurrent(tx, patientId);
    await checkRoom(tx, { patientId, branchId, staffId, date, time }, momentInIndia(new Date()));
    const id = newId();
    await insertAppointment(tx, {
      id,
      clinicId: actor.clinicId,
      patientId,
      branchId,
      membershipId: staffId,
      date,
      time,
      channel,
    });
    return {
      result: { appointmentId: id },
      audit: [record(id, { ...input, status: 'booked' })],
    };
  },
});

/** The appointment, if it still stands as the person saw it and may be changed this way. */
async function mustChange(
  tx: TenantTx,
  change: AppointmentChange,
  { appointmentId, seen }: { appointmentId: string; seen: Moment },
  now: Moment,
) {
  await holdPatients(tx);
  const found = await findAppointment(tx, appointmentId);
  if (!found) throw new AppError('not_found', 'That appointment was not found.');
  if (found.date !== seen.date || found.time !== seen.time) {
    throw new AppError('conflict', 'This appointment has changed. Look again.');
  }
  checkChange(change, found, now);
  return found;
}

export const moveAppointment = defineCommand({
  permission: may.move,
  input: moveAppointmentInput,
  async run({ tx, input }) {
    const now = momentInIndia(new Date());
    const found = await mustChange(tx, 'move', input, now);
    const { branchId, staffId, date, time } = input;
    await checkRoom(
      tx,
      { patientId: found.patientId, branchId, staffId, date, time, moving: found.id },
      now,
    );
    const changes = { branchId, membershipId: staffId, date, time };
    await updateAppointment(tx, found.id, changes);
    return {
      result: null,
      audit: [record(found.id, describe({ ...found, ...changes }), describe(found))],
    };
  },
});

export const cancelAppointment = defineCommand({
  permission: may.cancel,
  input: cancelAppointmentInput,
  async run({ tx, input }) {
    const found = await mustChange(tx, 'cancel', input, momentInIndia(new Date()));
    const changes = { status: 'cancelled' as const, cancelReason: input.reason };
    await updateAppointment(tx, found.id, changes);
    return {
      result: null,
      audit: [record(found.id, describe({ ...found, ...changes }), describe(found))],
    };
  },
});

export const markAppointment = defineCommand({
  permission: may.noShow,
  input: markAppointmentInput,
  async run({ tx, input }) {
    const change = input.noShow ? 'no_show' : 'undo_no_show';
    const found = await mustChange(tx, change, input, momentInIndia(new Date()));
    const changes = { status: input.noShow ? ('no_show' as const) : ('booked' as const) };
    await updateAppointment(tx, found.id, changes);
    return {
      result: null,
      audit: [record(found.id, describe({ ...found, ...changes }), describe(found))],
    };
  },
});
