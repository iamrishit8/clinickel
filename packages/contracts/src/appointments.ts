/** Appointments booked ahead. */
import { z } from 'zod';
import type { PatientSummary } from './patients.ts';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.');
const date = z.iso.date('Enter a date.');
const slot = { branchId: z.uuid(), staffId: z.uuid(), date, time };

/** Which appointment, and the time it was seen at: one moved since is not touched. */
const seen = { appointmentId: z.uuid(), seen: z.strictObject({ date, time }) };

export const bookAppointmentInput = z.strictObject({
  patientId: z.uuid(),
  ...slot,
  /** Online booking has its own way in. */
  channel: z.enum(['phone', 'desk']),
});

export const moveAppointmentInput = z.strictObject({ ...seen, ...slot });

export const cancelAppointmentInput = z.strictObject({
  ...seen,
  reason: z.enum(['patient', 'clinic', 'mistake']),
});

export const markAppointmentInput = z.strictObject({ ...seen, noShow: z.boolean() });

export const appointmentDayInput = z.strictObject({ branchId: z.uuid(), date });
export const patientAppointmentsInput = z.strictObject({ patientId: z.uuid() });

export interface Appointment {
  id: string;
  branchId: string;
  staffId: string;
  date: string;
  time: string;
  /** `attended` once they were given a token. */
  status: 'booked' | 'cancelled' | 'no_show' | 'attended';
  channel: 'phone' | 'desk' | 'online';
  patient: PatientSummary;
  /** Why it cannot be kept as it stands, if it cannot. */
  problem: 'holiday' | 'no_slot' | 'clash' | null;
}

export interface PatientAppointments {
  /** The record in use, even if an older one was asked about. */
  patient: PatientSummary;
  /** Booked from today on, soonest first. */
  upcoming: Appointment[];
}
