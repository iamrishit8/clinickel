/**
 * The recovery code: what a hub encrypts its backups with, and what the owner writes down to
 * read one after the hub computer is lost. 160 random bits, so it needs no slow hashing.
 */
import { randomBytes } from 'node:crypto';

// No 0, 1, 8 or 9 (base32), so that nothing on paper can be read two ways.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const LENGTH = 32;

export function newRecoveryCode(): string {
  const chars = [...randomBytes(LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]);
  return chars.join('').match(/.{4}/g)?.join('-') ?? '';
}

/** Accepts it as typed: any case, with or without the dashes and spaces. */
export function parseRecoveryCode(typed: string): Buffer | undefined {
  const code = typed.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== LENGTH || [...code].some((c) => !ALPHABET.includes(c))) return undefined;
  return Buffer.from(code, 'ascii');
}
