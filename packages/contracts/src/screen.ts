/** The waiting-room screen: a display that shows the queue and calls tokens. */
import { z } from 'zod';
import type { Wait } from './queue.ts';

/** What a screen is written and spoken in. Of two, the first is what it is written in. */
export const SCREEN_LANGUAGES = ['hi-en', 'hi', 'en'] as const;
export type ScreenLanguages = (typeof SCREEN_LANGUAGES)[number];

export const addScreenInput = z.strictObject({
  branchId: z.uuid(),
  languages: z.enum(SCREEN_LANGUAGES),
  /** Off: token numbers only. */
  showNames: z.boolean(),
  /** SHA-256 of a secret the display device made. The secret itself is never sent here. */
  secretHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export const removeScreenInput = z.strictObject({ screenId: z.uuid() });
export const screensInput = z.strictObject({ branchId: z.uuid() });

export const screenBoardInput = z.strictObject({
  clinicId: z.uuid(),
  screenId: z.uuid(),
  secret: z.string().min(32).max(128),
});

export interface WaitingScreen {
  id: string;
  languages: ScreenLanguages;
  showNames: boolean;
  createdAt: string;
}

/** One token as a screen shows it: never a full name, phone number or priority. */
export interface BoardToken {
  number: number;
  /** A first name and an initial, or null. */
  name: string | null;
}

export interface BoardDoctor {
  staffId: string;
  name: string;
  withDoctor: BoardToken[];
  atVitals: BoardToken[];
  /** The next few in the order of calling. */
  next: (BoardToken & { wait: Wait | null })[];
  /** Waiting beyond those listed. */
  more: number;
}

export interface BoardCall extends BoardToken {
  /** The same for as long as it is the same call. */
  id: string;
  to: 'doctor' | 'vitals';
  staffId: string;
  doctorName: string;
  at: string;
}

export interface Board {
  clinicName: string;
  branchName: string;
  date: string;
  /** The server's clock, so that a screen's own wrong one does not matter. */
  now: string;
  languages: ScreenLanguages;
  doctors: BoardDoctor[];
  calls: BoardCall[];
}
