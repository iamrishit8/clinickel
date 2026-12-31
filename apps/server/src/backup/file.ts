/**
 * The backup file: a readable header, then records as gzipped JSON lines under AES-256-GCM, then
 * the tag. The header is authenticated too. Records stream, so a large clinic fits in memory.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { PassThrough, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const MAGIC = 'CLINICKEL-BACKUP 1';
const TAG_BYTES = 16;
const HEADER_LIMIT = 512;

/** Wrong code, or a file that is damaged or not a backup. The cipher cannot tell them apart. */
export class BackupError extends Error {
  override readonly name = 'BackupError';
}

function cipherKey(key: Buffer, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', key, salt, 'clinickel backup', 32));
}

/** Written whole or not at all. `produce` hands over the records one at a time. */
export async function writeBackupFile(
  path: string,
  key: Buffer,
  produce: (write: (record: object) => Promise<void>) => Promise<void>,
): Promise<void> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = `${MAGIC} ${salt.toString('hex')} ${iv.toString('hex')}\n`;
  const cipher = createCipheriv('aes-256-gcm', cipherKey(key, salt), iv);
  cipher.setAAD(Buffer.from(header));

  const partial = `${path}.partial`;
  const file = createWriteStream(partial, { mode: 0o600, flush: true });
  file.write(header);
  const plain = new PassThrough();
  const sealed = pipeline(plain, createGzip(), cipher, file, { end: false });
  // Reported below, once the records have been handed over.
  sealed.catch(() => {});
  try {
    await produce(async (record) => {
      if (file.errored) throw file.errored;
      if (!plain.write(`${JSON.stringify(record)}\n`)) await once(plain, 'drain');
    });
    plain.end();
    await sealed;
    file.end(cipher.getAuthTag());
    await once(file, 'close');
    await rename(partial, path);
  } catch (error) {
    plain.destroy();
    file.destroy();
    await rm(partial, { force: true });
    throw error;
  }
}

async function readEnds(path: string) {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const head = Buffer.alloc(Math.min(HEADER_LIMIT, size));
    await file.read(head, 0, head.length, 0);
    const end = head.indexOf('\n') + 1;
    const header = head.subarray(0, end).toString('ascii');
    const found = /^CLINICKEL-BACKUP 1 ([0-9a-f]{32}) ([0-9a-f]{24})\n$/.exec(header);
    if (!found || size < end + TAG_BYTES) throw new BackupError('Not a Clinickel backup');
    const tag = Buffer.alloc(TAG_BYTES);
    await file.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    return {
      header,
      salt: Buffer.from(found[1] ?? '', 'hex'),
      iv: Buffer.from(found[2] ?? '', 'hex'),
      tag,
      from: end,
      to: size - TAG_BYTES,
    };
  } finally {
    await file.close();
  }
}

/**
 * The records, in order. The file is proved whole only when the last one has been read: reading
 * fails at the end if it is not, so act on nothing until the loop has finished.
 */
export async function* readBackupFile(path: string, key: Buffer): AsyncGenerator<unknown> {
  const { header, salt, iv, tag, from, to } = await readEnds(path);
  const decipher = createDecipheriv('aes-256-gcm', cipherKey(key, salt), iv);
  decipher.setAAD(Buffer.from(header));
  decipher.setAuthTag(tag);
  const body: Readable =
    to > from ? createReadStream(path, { start: from, end: to - 1 }) : new PassThrough().end();
  const plain = createGunzip();
  const opened = pipeline(body, decipher, plain);
  opened.catch(() => {});
  try {
    for await (const line of createInterface({ input: plain, crlfDelay: Infinity })) {
      yield JSON.parse(line) as unknown;
    }
    await opened;
  } catch {
    throw new BackupError('The recovery code is wrong or the backup is damaged');
  } finally {
    body.destroy();
    plain.destroy();
  }
}
