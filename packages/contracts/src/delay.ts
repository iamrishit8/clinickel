/** Telling patients that a doctor is running late. */
import { z } from 'zod';

/** Minutes late that may be told. 0 says the doctor is on time again. */
export const DELAY_MINUTES = [0, 15, 30, 45, 60, 90, 120] as const;

export const delaysInput = z.strictObject({ branchId: z.uuid() });

export const tellDelayInput = z.strictObject({
  branchId: z.uuid(),
  staffId: z.uuid(),
  /** Today as the screen showed it: a screen left from yesterday tells nobody. */
  date: z.iso.date(),
  /** When the session begins, as `HH:MM`. Null where the doctor has no sessions today. */
  session: z.iso.time({ precision: -1 }).nullable(),
  minutes: z.literal(DELAY_MINUTES),
});

/** `queued` is not yet handed to the message service; `sent` is, which is not proof of arrival. */
export const DELAY_MESSAGE_STATUSES = ['queued', 'sent', 'not_sent'] as const;
export type DelayMessageStatus = (typeof DELAY_MESSAGE_STATUSES)[number];

/** Why a message was not sent. */
export const DELAY_NOT_SENT = ['no_consent', 'expired', 'superseded', 'not_needed'] as const;
export type DelayNotSent = (typeof DELAY_NOT_SENT)[number];

/** The latest message to one person expected in a session. */
export interface DelayRecipient {
  id: string;
  name: string;
  phone: string;
  /** Booked for this time and not arrived, or else holding this token. */
  appointmentTime: string | null;
  number: number | null;
  status: DelayMessageStatus;
  why: DelayNotSent | null;
  /** The delay that message gave. */
  minutes: number;
}

export interface DelaySession {
  /** Null where the doctor has no sessions today. */
  starts: string | null;
  ends: string | null;
  /** It began a while ago and nobody has been called. */
  seemsLate: boolean;
  /** Who would be told now. */
  booked: number;
  waiting: number;
  /** What was last told, if anything. */
  told: { minutes: number; at: string } | null;
  recipients: DelayRecipient[];
}

export interface Delays {
  date: string;
  /** False where tokens are only read: alerts are sent from the clinic hub. */
  issuedHere: boolean;
  /** Doctors with a session still to tell about. */
  doctors: { staffId: string; name: string; sessions: DelaySession[] }[];
}
