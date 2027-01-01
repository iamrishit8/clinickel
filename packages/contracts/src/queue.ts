/** Walk-in tokens and the day's queue. */
import { z } from 'zod';
import type { Appointment } from './appointments.ts';
import type { PatientSummary } from './patients.ts';

export const QUEUE_STATUSES = ['waiting', 'vitals', 'ready', 'consulting', 'done', 'left'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

/** A clinic does not see this many with one doctor in a day. */
export const MAX_TOKEN = 999;

const status = z.enum(QUEUE_STATUSES);

export const checkInInput = z.strictObject({
  patientId: z.uuid(),
  branchId: z.uuid(),
  staffId: z.uuid(),
  /** The day they arrived. One kept on a device and sent another day is refused. */
  date: z.iso.date(),
  /** The highest number of this doctor's day that the device has been shown. */
  lastNumber: z.int().min(0).max(MAX_TOKEN).default(0),
});

export const moveTokenInput = z.strictObject({
  entryId: z.uuid(),
  /** Where the person saw it: one moved since is not touched. */
  from: status,
  to: status,
});

export const queueInput = z.strictObject({ branchId: z.uuid() });

export interface QueueEntry {
  id: string;
  staffId: string;
  number: number;
  status: QueueStatus;
  /** When they were booked for, if they were. */
  appointmentTime: string | null;
  checkedInAt: string;
  patient: PatientSummary;
  /** Another token of this doctor's day has the same number. */
  repeated: boolean;
}

export interface Queue {
  date: string;
  /** False where tokens are only to be read, because a clinic hub gives them. */
  issuedHere: boolean;
  /** In number order. */
  entries: QueueEntry[];
  /** Booked for today and not yet arrived. */
  expected: Appointment[];
}
