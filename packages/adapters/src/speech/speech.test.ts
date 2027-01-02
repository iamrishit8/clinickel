import { describe, expect, it } from 'vitest';
import { deepgramTranscriber } from './deepgram.ts';
import { sarvamTranscriber } from './sarvam.ts';
import type { AudioClip } from './transcriber.ts';

const clip: AudioClip = { audio: new Uint8Array([1, 2, 3]), type: 'audio/webm' };

function stub(status: number, body: string) {
  const calls: { url: string; init: RequestInit }[] = [];
  const send = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(body, { status }));
  }) as unknown as typeof fetch;
  return { calls, send };
}

describe('speech services', () => {
  it('asks Sarvam for mixed Hindi and English', async () => {
    const { calls, send } = stub(200, '{"transcript":" बुखार and cough "}');
    expect(await sarvamTranscriber('k', send).transcribe(clip)).toBe('बुखार and cough');
    const [call] = calls;
    expect(call?.url).toBe('https://api.sarvam.ai/speech-to-text');
    expect(call?.init.headers).toEqual({ 'api-subscription-key': 'k' });
    const form = call?.init.body as FormData;
    expect([form.get('model'), form.get('mode'), form.get('language_code')]).toEqual([
      'saaras:v4',
      'codemix',
      'hi-IN',
    ]);
    expect((form.get('file') as File).name).toBe('clip.webm');
  });

  it('asks Deepgram not to train on what it is sent', async () => {
    const body = { results: { channels: [{ alternatives: [{ transcript: 'fever' }] }] } };
    const { calls, send } = stub(200, JSON.stringify(body));
    expect(await deepgramTranscriber('k', send).transcribe(clip)).toBe('fever');
    expect(calls[0]?.url).toContain('language=multi');
    expect(calls[0]?.url).toContain('mip_opt_out=true');
    expect(calls[0]?.init.headers).toMatchObject({ authorization: 'Token k' });
  });

  it.each([
    [429, '', 'unreachable'],
    [503, '', 'unreachable'],
    [403, '', 'rejected'],
    [200, 'not json', 'unusable'],
    [200, '{}', 'unusable'],
  ])('tells a %i answer apart', async (status, body, failure) => {
    for (const make of [sarvamTranscriber, deepgramTranscriber]) {
      const service = make('k', stub(status, body).send);
      await expect(service.transcribe(clip)).rejects.toMatchObject({ failure });
    }
  });

  it('says a service that cannot be reached is worth trying again', async () => {
    const send = (() => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch;
    await expect(sarvamTranscriber('k', send).transcribe(clip)).rejects.toMatchObject({
      failure: 'unreachable',
    });
  });
});
