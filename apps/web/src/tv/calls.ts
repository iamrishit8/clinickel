/** Which calls are to be spoken, and which voice speaks them. */
import type { Board, BoardCall } from '@clinickel/contracts';

/** A call older than this has been acted on or missed: a screen coming back does not recite it. */
export const FRESH_MS = 120_000;

/** Calls made in the last while, by the server's clock. */
export const isFresh = (call: BoardCall, now: string, within = FRESH_MS) =>
  Date.parse(now) - Date.parse(call.at) <= within;

/**
 * The calls not yet heard. `heard` is null on a screen just opened, which says nothing about
 * calls made before it was there. Every call shown is added to it.
 */
export function newCalls(board: Board, heard: Set<string> | null) {
  const seen = heard ?? new Set(board.calls.map((call) => call.id));
  const fresh = board.calls.filter((call) => !seen.has(call.id) && isFresh(call, board.now));
  for (const call of board.calls) seen.add(call.id);
  return { heard: seen, fresh };
}

export interface Voice {
  lang: string;
  localService: boolean;
}

/**
 * A voice for a language, one that works with no internet first. India's own accent is preferred
 * among equals. Null where the device has none.
 */
export function voiceFor<V extends Voice>(voices: readonly V[], language: string): V | null {
  const rank = (voice: V) =>
    (voice.localService ? 2 : 0) + (voice.lang.toLowerCase().endsWith('in') ? 1 : 0);
  const speaks = voices.filter(
    (voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === language.toLowerCase(),
  );
  return speaks.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}
