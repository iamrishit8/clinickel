/** What a clinic sets up for itself: opening hours, doctors' fees and its letterhead. */
import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.');

export const setOpeningHoursInput = z.strictObject({
  branchId: z.uuid(),
  /** The whole week. An empty list means no hours are set. */
  periods: z
    .array(z.strictObject({ day: z.int().min(1).max(7), opens: time, closes: time }))
    .max(28),
});

const count = z.int().min(0).max(200);

export const setDoctorScheduleInput = z.strictObject({
  staffId: z.uuid(),
  branchId: z.uuid(),
  /** The doctor's whole week at this branch. */
  sessions: z
    .array(
      z.strictObject({
        day: z.int().min(1).max(7),
        starts: time,
        ends: time,
        slotMinutes: z.int().min(5).max(120),
        walkInQuota: count,
        onlineQuota: count,
      }),
    )
    .max(28),
});

const date = z.iso.date('Enter a date.');

export const addHolidayInput = z.strictObject({
  /** `null` for every branch. */
  branchId: z.uuid().nullable(),
  /** `null` for every doctor. */
  staffId: z.uuid().nullable(),
  from: date,
  to: date,
  reason: z.string().trim().min(1, 'Give a reason.').max(100),
});

export const cancelHolidayInput = z.strictObject({ holidayId: z.uuid() });

export type SessionInput = z.output<typeof setDoctorScheduleInput>['sessions'][number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((text) => text || null)
    .nullable();

/** One lakh rupees. The same limit as `MAX_FEE_PAISE` in core. */
const fee = z.int().min(0).max(10_000_000);

export const setDoctorProfileInput = z.strictObject({
  staffId: z.uuid(),
  qualifications: optionalText(200),
  consultationFeePaise: fee,
  followUpFeePaise: fee,
  /** A visit within this many days of the last one is a follow-up. 0 means none are. */
  followUpDays: z.int().min(0).max(365),
});

/** A logo of about 150 KB, written as a data address so that it works with no internet. */
export const MAX_LOGO_URL_LENGTH = 200_000;

// Only pictures that cannot carry script: never SVG.
const logo = z
  .string()
  .max(MAX_LOGO_URL_LENGTH, 'The logo is too large.')
  .regex(
    /^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[A-Za-z0-9+/]*={0,2}$/,
    'The logo must be a PNG or JPEG picture.',
  );

export const setLetterheadInput = z.strictObject({
  /** A line under the clinic's name. */
  tagline: optionalText(150),
  /** Printed at the foot of each page. */
  footer: optionalText(300),
  logo: logo.nullable(),
});

export type OpeningHoursInput = z.input<typeof setOpeningHoursInput>;
export type LetterheadDetails = z.output<typeof setLetterheadInput>;
export type DoctorProfile = Omit<z.output<typeof setDoctorProfileInput>, 'staffId'>;

export interface ClinicSetup {
  hours: { branchId: string; day: number; opens: string; closes: string }[];
  /** Everyone with the doctor role, working or not. */
  doctors: {
    staffId: string;
    fullName: string;
    registrationNumber: string | null;
    active: boolean;
    profile: DoctorProfile | null;
  }[];
  /** One for each doctor and branch that has been saved. */
  schedules: { staffId: string; branchId: string; sessions: SessionInput[] }[];
  /** `null` until it is first saved. */
  letterhead: LetterheadDetails | null;
}
