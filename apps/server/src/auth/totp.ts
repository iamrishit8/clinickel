/**
 * Codes from an authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds). They
 * need no network, so an owner can use one on a hub with the internet down.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { sameText } from './secrets.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;

export function base32(bytes: Uint8Array): string {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? [])
    .map((group) => ALPHABET[parseInt(group.padEnd(5, '0'), 2)])
    .join('');
}

function fromBase32(text: string): Buffer {
  const bits = [...text]
    .map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

export const newTotpSecret = () => base32(randomBytes(20));

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 0xf;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
}

export const totpStep = (at: Date) => Math.floor(at.getTime() / STEP_MS);

/**
 * The time step the code belongs to, or nothing. One step either side is taken,
 * for clocks that differ a little. A step already used is refused.
 */
export function matchTotp(
  secret: string,
  code: string,
  at: Date,
  usedStep: number | null,
): number | undefined {
  const now = totpStep(at);
  return [now - 1, now, now + 1].find(
    (step) => step > (usedStep ?? -1) && sameText(totpCode(secret, step), code),
  );
}

export function totpUri(secret: string, account: string): string {
  const label = `Clinickel:${account}`;
  return `otpauth://totp/${encodeURIComponent(label)}?secret=${secret}&issuer=Clinickel`;
}
