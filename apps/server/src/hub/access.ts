/**
 * Over plain HTTP, another device may fetch the app and the hub's certificate, and nothing else:
 * no clinic data crosses the Wi-Fi unencrypted. The hub computer itself may use `localhost`.
 */
import { X509Certificate } from 'node:crypto';
import type { Socket } from 'node:net';
import { AppError } from '@clinickel/core';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { addressesForDevices, type HubNames } from './network.ts';

/** What the running HTTPS listener tells the rest of the server. */
export interface LocalTls {
  port(): number;
  names(): HubNames;
  authorityCertificate: string;
}

function socketOf(c: Context): (Socket & { encrypted?: boolean }) | undefined {
  type Env = { incoming?: { socket?: Socket & { encrypted?: boolean } } };
  return (c.env as Env | undefined)?.incoming?.socket;
}

/** Read from the connection itself: a request line or header can claim anything. */
export const isEncrypted = (c: Context) => socketOf(c)?.encrypted === true;

export function isThisComputer(address: string | undefined): boolean {
  return address === '::1' || /^(::ffff:)?127\./.test(address ?? '');
}

export const encryptedOrLocal: MiddlewareHandler = async (c, next) => {
  if (!isEncrypted(c) && !isThisComputer(socketOf(c)?.remoteAddress)) {
    throw new AppError('forbidden', 'Open Clinickel with its secure (https) address.');
  }
  await next();
};

export function connectRoutes(tls: LocalTls) {
  const authority = new X509Certificate(tls.authorityCertificate);
  return new Hono()
    .get('/info.json', (c) =>
      c.json({
        secureUrls: addressesForDevices(tls.names()).map((name) => `https://${name}:${tls.port()}`),
        fingerprint: authority.fingerprint256,
      }),
    )
    .get('/clinickel-ca.crt', (c) =>
      // This type makes iOS offer to install it, and the binary form suits Android and Windows.
      c.body(new Uint8Array(authority.raw), 200, {
        'content-type': 'application/x-x509-ca-cert',
      }),
    );
}
