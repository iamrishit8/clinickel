/** Walk-in tokens and the day's queue. */
import { z } from 'zod';
import type { Appointment } from './appointments.ts';
import type { PatientSummary } from './patients.ts';

export const QUEUE_STATUSES = ['waiting', 'vitals', 'ready', 'consulting', 'done', 'left'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

/** Why someone may be seen before their number. */
export const PRIORITIES = ['none', 'elderly', 'emergency'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const MAX_REASON = 200;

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

export const prioritiseInput = z.strictObject({
  entryId: z.uuid(),
  /** What the person saw: a priority changed since is not overwritten. */
  from: z.enum(PRIORITIES),
  to: z.enum(PRIORITIES),
  reason: z.string().trim().min(3).max(MAX_REASON),
});

export const queueInput = z.strictObject({ branchId: z.uuid() });

/**
 * Minutes from now until the doctor is likely to call someone, always as a range. Otherwise why
 * none is given: the doctor has called nobody yet, or nobody for a while, or has seen too few
 * patients to tell their pace.
 */
export type Wait =
  { state: 'expected'; from: number; to: number } | { state: 'not_started' | 'paused' | 'unknown' };

export interface QueueEntry {
  id: string;
  staffId: string;
  number: number;
  status: QueueStatus;
  priority: Priority;
  /** Why a person set it. Null where nobody has: "elderly" then means by age. */
  priorityReason: string | null;
  /** Place in the order of calling, from 1. Null once with the doctor, seen or gone. */
  turn: number | null;
  /** Null once with the doctor, seen or gone, and where tokens are only read. */
  wait: Wait | null;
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
  /** In number order; `turn` gives the order of calling. */
  entries: QueueEntry[];
  /** Booked for today and not yet arrived. */
  expected: Appointment[];
}
