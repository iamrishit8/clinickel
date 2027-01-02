/** What to say when a write was not done: the hub's own reason where it gave one the reader can act on. */
import { ApiError } from './api.ts';

export function writeFailure(
  thrown: unknown,
  words: { unreachable: string; refused: string; failed: string },
): string {
  if (!(thrown instanceof ApiError)) return words.failed;
  if (thrown.code === 'unreachable') return words.unreachable;
  if (thrown.code === 'conflict' || thrown.code === 'validation_failed') return thrown.message;
  if (thrown.code === 'forbidden' || thrown.code === 'unauthenticated') return words.refused;
  return words.failed;
}
