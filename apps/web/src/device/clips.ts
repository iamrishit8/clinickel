/**
 * Dictation on the device. A recording is kept first, then sent to be written out, so that none is
 * lost to a poor connection; with the hub or the internet away it waits here.
 */
import type { ClipType, Transcript } from '@clinickel/contracts';
import { newId } from '@clinickel/core';
import { ApiError, post } from '../auth/api.ts';
import type { Clip, Owner, Store } from './store.ts';

/** Longer than the hub waits for the speech service. */
const WAIT_MS = 45_000;
const TRY_AGAIN: ReadonlySet<string> = new Set([
  'unreachable',
  'unavailable',
  'unauthenticated',
  'internal',
]);

export type SendClip = (clip: Clip) => Promise<Transcript>;

const sendClip: SendClip = ({ patientId, type, audio, staffId }) =>
  post<Transcript>(
    '/api/dictation/transcribe',
    { patientId, type, audio },
    newId(),
    staffId,
    WAIT_MS,
  );

export const keepClip = (
  store: Store,
  owner: Owner,
  clip: { patientId: string; madeAt: number; type: ClipType; audio: string },
) => store.db.clips.add({ ...clip, clinicId: owner.clinicId, staffId: owner.staffId } as Clip);

/** This person's recordings about one patient, in the order they were made. */
export const clipsOf = async (store: Store, owner: Owner, patientId: string) =>
  (await store.db.clips.where('patientId').equals(patientId).toArray())
    .filter((clip) => clip.staffId === owner.staffId && clip.clinicId === owner.clinicId)
    .sort((a, b) => a.madeAt - b.madeAt);

export const discardClips = (store: Store, clips: readonly Clip[]) =>
  store.db.clips.bulkDelete(clips.map((clip) => clip.seq));

// One round at a time, so that no recording is sent twice at once.
let round: Promise<unknown> = Promise.resolve();

/** Sends what is not yet written out. Resolves to false where something is left to try again. */
export function writeOut(
  store: Store,
  owner: Owner,
  patientId: string,
  send: SendClip = sendClip,
): Promise<boolean> {
  const next = round
    .catch(() => undefined)
    .then(async () => {
      for (const clip of await clipsOf(store, owner, patientId)) {
        if (clip.text !== undefined || clip.refused) continue;
        try {
          const { text, demonstration } = await send(clip);
          await store.db.clips.update(clip.seq, { text, demonstration, audio: undefined });
        } catch (thrown) {
          const code = thrown instanceof ApiError ? thrown.code : 'internal';
          if (TRY_AGAIN.has(code)) return false;
          await store.db.clips.update(clip.seq, { refused: true });
        }
      }
      return true;
    });
  round = next;
  return next;
}
