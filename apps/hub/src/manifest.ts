/** A release's description, signed by the publisher's Ed25519 key. */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import type { SignedManifest } from '@clinickel/adapters';
import { z } from 'zod';
import { VERSION_PATTERN } from './layout.ts';

const manifestSchema = z.object({
  version: z.string().regex(VERSION_PATTERN),
  platform: z.string(),
  archive: z.string().regex(/^[a-z0-9.-]+\.tar\.gz$/),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export type Manifest = z.infer<typeof manifestSchema>;

export class ManifestError extends Error {
  override readonly name = 'ManifestError';
}

/** `privateKey` is PEM, kept by the publisher. `publicKey` is what every hub is installed with. */
export function newSigningKey(): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync('ed25519');
  return {
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

export function signManifest(manifest: Manifest, privateKey: string): SignedManifest {
  const text = JSON.stringify(manifest);
  const signature = sign(null, Buffer.from(text), createPrivateKey(privateKey));
  return { manifest: text, signature: signature.toString('base64') };
}

export function openManifest(signed: SignedManifest, publicKey: string): Manifest {
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  });
  const signature = Buffer.from(signed.signature, 'base64');
  if (!verify(null, Buffer.from(signed.manifest), key, signature)) {
    throw new ManifestError('The release is not signed by the publisher');
  }
  return manifestSchema.parse(JSON.parse(signed.manifest));
}
