/** Dictation: short recordings a doctor makes, written out for them to check. */
import { z } from 'zod';

/** Each recording is cut before this, within what speech services take at once. */
export const CLIP_SECONDS = 25;
/** One recording as base64 text: room for thirty seconds at 128 kbit/s. */
export const MAX_CLIP_AUDIO = 1_000_000;
export const MAX_CLIP_BODY = MAX_CLIP_AUDIO + 4 * 1024;

export const CLIP_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'] as const;
export type ClipType = (typeof CLIP_TYPES)[number];

export const transcribeClipInput = z.strictObject({
  patientId: z.uuid(),
  type: z.enum(CLIP_TYPES),
  audio: z
    .string()
    .min(1)
    .max(MAX_CLIP_AUDIO)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'That is not a recording.'),
});
export type TranscribeClip = z.infer<typeof transcribeClipInput>;

export interface Transcript {
  /** Empty where no speech was heard. A draft until the doctor has read it. */
  text: string;
  demonstration: boolean;
}

/** What this server can do with a recording: the demonstration invents what it answers. */
export interface DictationState {
  state: 'ready' | 'demonstration' | 'not_set_up';
}
