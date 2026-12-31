/** Keeps the hub's certificates in its data directory and replaces the server one when needed. */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createAuthority,
  issueServerCertificate,
  needsNewCertificate,
  type KeyAndCertificate,
} from './certificates.ts';
import type { HubNames } from './network.ts';

async function read(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Written whole or not at all. Keys are readable by the hub's own account only. */
async function write(path: string, content: string): Promise<void> {
  await writeFile(`${path}.new`, content, { mode: 0o600, flush: true });
  await rename(`${path}.new`, path);
}

async function readPair(dir: string, name: string) {
  return {
    key: await read(join(dir, `${name}.key`)),
    certificate: await read(join(dir, `${name}.crt`)),
  };
}

async function writePair(dir: string, name: string, pair: KeyAndCertificate): Promise<void> {
  await write(join(dir, `${name}.key`), pair.key);
  await write(join(dir, `${name}.crt`), pair.certificate);
}

async function loadAuthority(dir: string): Promise<KeyAndCertificate> {
  const { key, certificate } = await readPair(dir, 'authority');
  if (key && certificate) return { key, certificate };
  // The certificate is written last, so a key alone was never given to any device.
  if (!certificate) {
    const created = await createAuthority();
    await writePair(dir, 'authority', created);
    return created;
  }
  // Devices trust this certificate. Replacing it silently would cut every one of them off.
  throw new Error('The hub certificate authority has lost its key. Restore it from a backup.');
}

export interface HubCertificates {
  authority: KeyAndCertificate;
  server: KeyAndCertificate;
}

export async function loadCertificates(
  dataDir: string,
  names: HubNames,
  now = new Date(),
): Promise<HubCertificates> {
  const dir = join(dataDir, 'tls');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const authority = await loadAuthority(dir);
  const { key, certificate } = await readPair(dir, 'server');
  if (key && certificate && !needsNewCertificate({ key, certificate }, authority, names, now)) {
    return { authority, server: { key, certificate } };
  }
  const server = await issueServerCertificate(authority, names, now);
  await writePair(dir, 'server', server);
  return { authority, server };
}
