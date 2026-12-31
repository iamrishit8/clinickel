/**
 * A hub's key is `<clinic ID>.<secret>`: the clinic to look in, and the proof. The cloud keeps
 * only the secret's hash. The secret is 256 random bits, so a fast hash is enough.
 */
import { createHash, randomBytes } from 'node:crypto';

export const HUB_KEY_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

export const hashHubSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** The key to put on the hub, and the hash to register in the cloud. */
export function newHubKey(clinicId: string) {
  const secret = randomBytes(32).toString('base64url');
  return { key: `${clinicId}.${secret}`, keyHash: hashHubSecret(secret) };
}
