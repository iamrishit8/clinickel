/**
 * Deepgram Nova-3, multilingual. Only a candidate in the bake-off: the server does not use it.
 * https://developers.deepgram.com/docs/multilingual-code-switching
 */
import { z } from 'zod';
import { ask } from './request.ts';
import { TranscriberError, type Transcriber } from './transcriber.ts';

const MODEL = 'nova-3';
// Recordings of a consultation are not to be used for training.
const QUERY = `model=${MODEL}&language=multi&smart_format=true&mip_opt_out=true`;
const answer = z.object({
  results: z.object({
    channels: z.tuple(
      [z.object({ alternatives: z.tuple([z.object({ transcript: z.string() })], z.unknown()) })],
      z.unknown(),
    ),
  }),
});

export function deepgramTranscriber(key: string, send: typeof fetch = fetch): Transcriber {
  return {
    model: `deepgram ${MODEL}`,
    demonstration: false,
    async transcribe({ audio, type }) {
      const body = await ask(send, `https://api.deepgram.com/v1/listen?${QUERY}`, {
        method: 'POST',
        headers: { authorization: `Token ${key}`, 'content-type': type },
        body: audio,
      });
      const read = answer.safeParse(body);
      if (!read.success) throw new TranscriberError('unusable');
      return read.data.results.channels[0].alternatives[0].transcript.trim();
    },
  };
}
