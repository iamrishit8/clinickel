import 'fake-indexeddb/auto';
import { newId } from '@clinickel/core';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../auth/api.ts';
import { clipsOf, discardClips, keepClip, writeOut, type SendClip } from './clips.ts';
import { createStore, type Owner } from './store.ts';

const owner: Owner = { clinicId: newId(), staffId: newId(), roles: ['doctor'] };
const patientId = newId();
const clip = (madeAt: number, audio: string) => ({
  patientId,
  madeAt,
  type: 'audio/webm' as const,
  audio,
});
const words: SendClip = ({ audio }) =>
  Promise.resolve({ text: `heard ${audio ?? ''}`, demonstration: false });

describe('recordings on the device', () => {
  it('wait while the hub is away, then are written out in order and lose their sound', async () => {
    const store = createStore(newId());
    await keepClip(store, owner, clip(2, 'b'));
    await keepClip(store, owner, clip(1, 'a'));
    const away: SendClip = () => Promise.reject(new ApiError('unreachable'));
    expect(await writeOut(store, owner, patientId, away)).toBe(false);
    expect((await clipsOf(store, owner, patientId)).map((one) => one.audio)).toEqual(['a', 'b']);

    expect(await writeOut(store, owner, patientId, words)).toBe(true);
    const kept = await clipsOf(store, owner, patientId);
    expect(kept.map((one) => [one.text, one.audio])).toEqual([
      ['heard a', undefined],
      ['heard b', undefined],
    ]);
    await discardClips(store, kept);
    expect(await clipsOf(store, owner, patientId)).toEqual([]);
  });

  it('marks one the service will not write out, and goes on to the next', async () => {
    const store = createStore(newId());
    await keepClip(store, owner, clip(1, 'a'));
    await keepClip(store, owner, clip(2, 'b'));
    const picky: SendClip = (one) =>
      one.audio === 'a' ? Promise.reject(new ApiError('conflict')) : words(one);
    expect(await writeOut(store, owner, patientId, picky)).toBe(true);
    const kept = await clipsOf(store, owner, patientId);
    expect(kept.map((one) => [one.refused, one.text])).toEqual([
      [true, undefined],
      [undefined, 'heard b'],
    ]);
  });

  it('are shown only to the person who made them', async () => {
    const store = createStore(newId());
    await keepClip(store, owner, clip(1, 'a'));
    expect(await clipsOf(store, { ...owner, staffId: newId() }, patientId)).toEqual([]);
  });
});
