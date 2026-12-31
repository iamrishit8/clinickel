/** The entry that the computer's service manager runs: `node supervisor.mjs` in the hub's folder. */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supervise } from './supervisor.ts';

const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
process.once('SIGTERM', () => stop.abort());

const root = process.argv[2] ?? dirname(fileURLToPath(import.meta.url));
await supervise({ root, signal: stop.signal });
process.exit(0);
