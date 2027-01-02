/** Writing out a short recording of someone speaking. What comes back is unchecked. */

export const AUDIO_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'] as const;
export type AudioType = (typeof AUDIO_TYPES)[number];

export interface AudioClip {
  /** At most thirty seconds. Nothing about the patient goes with it. */
  audio: Uint8Array<ArrayBuffer>;
  type: AudioType;
}

export interface Transcriber {
  model: string;
  /** Answers with invented words, whatever was said. Never for real patients. */
  demonstration: boolean;
  /** Empty where no speech was heard. */
  transcribe(clip: AudioClip): Promise<string>;
}

/**
 * `unreachable` is worth trying again later; the others are not. The message never quotes the
 * service, which may hold what was said.
 */
export type TranscriberFailure = 'unreachable' | 'rejected' | 'unusable';

export class TranscriberError extends Error {
  override readonly name = 'TranscriberError';
  readonly failure: TranscriberFailure;

  constructor(failure: TranscriberFailure) {
    super(`The recording was not written out: ${failure}`);
    this.failure = failure;
  }
}
