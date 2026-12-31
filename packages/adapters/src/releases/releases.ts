/**
 * Where a hub finds new versions of itself: per platform, one signed description of the latest
 * release and the archive it names. The feed is not trusted; the hub checks the signature.
 */
import { createWriteStream } from 'node:fs';
import { copyFile, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

export interface SignedManifest {
  /** JSON text, exactly as signed. */
  manifest: string;
  /** Base64. */
  signature: string;
}

export interface ReleaseFeed {
  /** Undefined when nothing has been published for this platform. */
  latest(platform: string): Promise<SignedManifest | undefined>;
  /** `name` is relative to the feed. Fails beyond `maxBytes`, so a bad feed cannot fill a disk. */
  download(name: string, to: string, maxBytes: number): Promise<void>;
}

export class ReleaseFeedError extends Error {
  override readonly name = 'ReleaseFeedError';
}

const SLOW_LINE_MS = 60 * 60 * 1000;

function httpFeed(base: URL): ReleaseFeed {
  const get = async (name: string, timeoutMs: number) => {
    const url = new URL(name, base);
    if (url.origin !== base.origin) throw new ReleaseFeedError('Release named elsewhere');
    return fetch(url, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  };
  return {
    async latest(platform) {
      const response = await get(`${platform}.json`, 30_000);
      if (response.status === 404) return undefined;
      if (!response.ok) throw new ReleaseFeedError(`Feed answered ${response.status}`);
      return (await response.json()) as SignedManifest;
    },
    async download(name, to, maxBytes) {
      const response = await get(name, SLOW_LINE_MS);
      if (!response.ok || !response.body) throw new ReleaseFeedError('Download refused');
      let received = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          received += chunk.length;
          done(received > maxBytes ? new ReleaseFeedError('Download too large') : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(to));
    },
  };
}

/** The simulator: a folder laid out as the real feed is. */
export function folderReleaseFeed(dir: string): ReleaseFeed {
  return {
    async latest(platform) {
      try {
        return JSON.parse(await readFile(join(dir, `${platform}.json`), 'utf8')) as SignedManifest;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async download(name, to, maxBytes) {
      const from = join(dir, name);
      if ((await stat(from)).size > maxBytes) throw new ReleaseFeedError('Download too large');
      await copyFile(from, to);
    },
  };
}

/** `https:` in use; `file:` for the simulator; plain `http:` to this computer only. */
export function releaseFeed(url: string): ReleaseFeed {
  const base = new URL(url.endsWith('/') ? url : `${url}/`);
  if (base.protocol === 'file:') return folderReleaseFeed(fileURLToPath(base));
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.protocol !== 'https:' && !local) throw new ReleaseFeedError('The feed must use HTTPS');
  return httpFeed(base);
}
