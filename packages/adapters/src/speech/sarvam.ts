/**
 * Sarvam AI speech-to-text. `codemix` writes Hindi words in Devanagari and English words in Latin
 * letters, as they were spoken. https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe
 */
import { z } from 'zod';
import { ask } from './request.ts';
import { TranscriberError, type Transcriber } from './transcriber.ts';

const MODEL = 'saaras:v4';
const answer = z.object({ transcript: z.string() });

export function sarvamTranscriber(key: string, send: typeof fetch = fetch): Transcriber {
  return {
    model: `sarvam ${MODEL}`,
    demonstration: false,
    async transcribe({ audio, type }) {
      const form = new FormData();
      const extension = type.slice('audio/'.length);
      form.set('file', new Blob([audio], { type }), `clip.${extension}`);
      form.set('model', MODEL);
      form.set('mode', 'codemix');
      form.set('language_code', 'hi-IN');
      const body = await ask(send, 'https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': key },
        body: form,
      });
      const read = answer.safeParse(body);
      if (!read.success) throw new TranscriberError('unusable');
      return read.data.transcript.trim();
    },
  };
}
