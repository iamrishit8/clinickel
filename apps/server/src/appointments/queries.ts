/** What can be read of the appointment book. Every patient named in an answer is recorded. */
import {
  appointmentDayInput,
  patientAppointmentsInput,
  type Appointment,
  type PatientAppointments,
} from '@clinickel/contracts';
import { AppError, APPOINTMENT_PERMISSIONS as may, momentInIndia } from '@clinickel/core';
import {
  appointmentsOfPatients,
  appointmentsOn,
  bookedFrom,
  currentPatients,
  currentPatientsById,
  patientGroup,
  type AppointmentRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { summaryOf } from '../patients/matches.ts';
import { defineQuery } from '../pipeline/command.ts';
import { problemOf, readTimetable } from './book.ts';

/** With each patient and what is wrong. `everything` holds all else booked on those days. */
async function shown(
  tx: TenantTx,
  rows: AppointmentRow[],
  everything: readonly AppointmentRow[],
): Promise<Appointment[]> {
  const now = momentInIndia(new Date());
  const patients = await currentPatientsById(tx, [...new Set(rows.map((row) => row.patientId))]);
  const timetable = await readTimetable(tx, now.date);
  return rows.map((row) => {
    const patient = patients.get(row.patientId);
    if (!patient) throw new Error('An appointment has no patient');
    return {
      id: row.id,
      branchId: row.branchId,
      staffId: row.membershipId,
      date: row.date,
      time: row.time,
      status: row.status,
      channel: row.channel,
      patient: summaryOf(patient),
      problem: problemOf(timetable, row, everything, now),
    };
  });
}

const viewed = (patientIds: string[]) =>
  [...new Set(patientIds)].map((entityId) => ({ entityType: 'patient', entityId }));

const viewedIn = (list: Appointment[]) => viewed(list.map((one) => one.patient.id));

/** One branch's book for one date, without what was cancelled. */
export const readDay = defineQuery({
  permission: may.list,
  input: appointmentDayInput,
  async run({ tx, input }) {
    const rows = (await appointmentsOn(tx, input.branchId, input.date)).filter(
      (row) => row.status !== 'cancelled',
    );
    const result = await shown(tx, rows, rows);
    return { result, viewed: viewedIn(result) };
  },
});

/** Everything booked from today that can no longer be kept as it stands. */
export const readToMove = defineQuery({
  permission: may.list,
  input: z.strictObject({}),
  async run({ tx }) {
    const rows = await bookedFrom(tx, momentInIndia(new Date()).date);
    const result = (await shown(tx, rows, rows)).filter((one) => one.problem);
    return { result, viewed: viewedIn(result) };
  },
});

/** What the desk needs when someone rings. */
export const readPatientAppointments = defineQuery({
  permission: may.list,
  input: patientAppointmentsInput,
  async run({ tx, input }) {
    const [current] = await currentPatients(tx, [input.patientId]);
    if (!current) throw new AppError('not_found', 'That patient was not found.');
    const records = await patientGroup(tx, current.id);
    const today = momentInIndia(new Date()).date;
    const rows = (
      await appointmentsOfPatients(
        tx,
        records.map((record) => record.id),
        today,
      )
    ).filter((row) => row.status === 'booked');
    const result: PatientAppointments = {
      patient: summaryOf(current),
      upcoming: await shown(tx, rows, await bookedFrom(tx, today)),
    };
    return { result, viewed: viewed([current.id]) };
  },
});
