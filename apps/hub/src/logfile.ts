/** The hub's log, capped so that it cannot fill the disk over months. */
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

const MAX_BYTES = 5_000_000;
const OLD_FILES = 3;

export function logFile(path: string): (text: string) => void {
  mkdirSync(dirname(path), { recursive: true });
  return (text) => {
    try {
      if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) {
        for (let i = OLD_FILES - 1; i >= 0; i -= 1) {
          const from = i === 0 ? path : `${path}.${i}`;
          if (statSync(from, { throwIfNoEntry: false })) renameSync(from, `${path}.${i + 1}`);
        }
      }
      appendFileSync(path, text);
    } catch {
      // A full disk must not stop the clinic's server.
    }
  };
}
