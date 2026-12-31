/** Fetches a newer release, checks it and unpacks it beside the one in use. Changes no state. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { ReleaseFeed } from '@clinickel/adapters';
import { isNewer, type HubState, type Layout } from './layout.ts';
import { ManifestError, openManifest } from './manifest.ts';
import { run } from './run.ts';

export const platformName = () => `${process.platform}-${process.arch}`;

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/** The version now ready to be tried, or undefined when there is nothing newer. */
export async function stageRelease({
  at,
  state,
  feed,
  publicKey,
  platform = platformName(),
}: {
  at: Layout;
  state: HubState;
  feed: ReleaseFeed;
  publicKey: string;
  platform?: string;
}): Promise<string | undefined> {
  const signed = await feed.latest(platform);
  if (!signed) return undefined;
  const manifest = openManifest(signed, publicKey);
  const { version } = manifest;
  if (manifest.platform !== platform) throw new ManifestError('Release for another platform');
  // Only forwards: an old signed release must not be a way back to an old fault.
  if (!isNewer(version, state.current) || state.bad.includes(version)) return undefined;
  if (version === state.staged) return undefined;

  await mkdir(at.downloads, { recursive: true });
  const archive = join(at.downloads, manifest.archive);
  const unpacked = `${at.release(version)}.partial`;
  try {
    await feed.download(manifest.archive, archive, manifest.bytes);
    if ((await sha256(archive)) !== manifest.sha256) {
      throw new ManifestError('The download is not what was signed');
    }
    // Into a new, empty folder.
    await rm(unpacked, { recursive: true, force: true });
    await mkdir(unpacked, { recursive: true });
    await run('tar', ['-xzf', archive, '-C', unpacked]);
    const inside = JSON.parse(await readFile(join(unpacked, 'release.json'), 'utf8')) as {
      version?: unknown;
    };
    if (inside.version !== version) throw new ManifestError('The release names another version');
    await rm(at.release(version), { recursive: true, force: true });
    await rename(unpacked, at.release(version));
  } finally {
    await rm(archive, { force: true });
    await rm(unpacked, { recursive: true, force: true });
  }
  return version;
}
