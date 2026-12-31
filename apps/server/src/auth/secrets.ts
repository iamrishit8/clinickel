/** Random codes and tokens, and how they are kept: only as hashes. */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt) as (
  secret: string,
  salt: Buffer,
  length: number,
) => Promise<Buffer>;

/** For long random secrets, which cannot be guessed from their hash. */
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

export const newToken = () => randomBytes(32).toString('base64url');

export const newCode = () => String(randomInt(1_000_000)).padStart(6, '0');

export function sameText(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** A PIN is short, so its hash is salted and slow. */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(pin, salt, 32)).toString('hex')}`;
}

export async function pinMatches(pin: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split(':');
  const found = await derive(pin, Buffer.from(salt, 'hex'), 32);
  return sameText(found.toString('hex'), hash);
}
