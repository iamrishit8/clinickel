/** Where everything is in an installed hub, and the two files that describe it. */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

export function layout(root: string) {
  return {
    root,
    /** Settings, some secret: the sync key and the recovery code. */
    env: join(root, 'hub.env'),
    state: join(root, 'state.json'),
    lock: join(root, 'supervisor.pid'),
    data: join(root, 'data'),
    database: join(root, 'data', 'postgres'),
    /** The database as it was before an update, until the update has proved itself. */
    snapshot: join(root, 'data', 'pre-update'),
    releases: join(root, 'releases'),
    release: (version: string) => join(root, 'releases', version),
    downloads: join(root, 'downloads'),
    log: join(root, 'logs', 'hub.log'),
    supervisor: join(root, 'supervisor.mjs'),
  };
}

export type Layout = ReturnType<typeof layout>;

export const VERSION_PATTERN = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const version = z.string().regex(VERSION_PATTERN);

export function isNewer(candidate: string, than: string): boolean {
  const parts = (v: string) => v.split('.').map(Number);
  const [a, b] = [parts(candidate), parts(than)];
  const at = a.findIndex((part, i) => part !== b[i]);
  return at >= 0 && (a[at] ?? 0) > (b[at] ?? 0);
}

const stateSchema = z.object({
  current: version,
  previous: version.optional(),
  /** Downloaded, checked and unpacked, waiting for a quiet hour. */
  staged: version.optional(),
  /** An update being tried. Still here at start means it was interrupted. */
  trial: z.object({ from: version, to: version }).optional(),
  /** Versions that failed here. Never tried again. */
  bad: z.array(version).default([]),
});

export type HubState = z.infer<typeof stateSchema>;

/** Written whole or not at all, so that a power cut leaves the old one or the new one. */
export async function writeWhole(path: string, content: string): Promise<void> {
  await writeFile(`${path}.new`, content, { mode: 0o600, flush: true });
  await rename(`${path}.new`, path);
}

export async function readState(at: Layout): Promise<HubState> {
  return stateSchema.parse(JSON.parse(await readFile(at.state, 'utf8')));
}

export const writeState = (at: Layout, state: HubState) =>
  writeWhole(at.state, `${JSON.stringify(state, null, 2)}\n`);

export type Settings = Record<string, string>;

/** `NAME=value` lines. A value is everything after the first `=`, spaces and all. */
export async function readSettings(at: Layout): Promise<Settings> {
  const text = await readFile(at.env, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const lines = text.split(/\r?\n/).filter((line) => line && !line.startsWith('#'));
  return Object.fromEntries(
    lines.map((line) => {
      const cut = line.indexOf('=');
      return [line.slice(0, cut).trim(), line.slice(cut + 1)];
    }),
  );
}

export async function writeSettings(at: Layout, settings: Settings): Promise<void> {
  const lines = Object.entries(settings).map(([name, value]) => {
    if (/[\r\n]/.test(value)) throw new Error(`${name} must be one line`);
    return `${name}=${value}`;
  });
  await writeWhole(at.env, `${lines.join('\n')}\n`);
}
