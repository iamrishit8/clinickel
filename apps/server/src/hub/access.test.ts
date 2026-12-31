import { X509Certificate } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { createAuthority } from './certificates.ts';

let app: ReturnType<typeof createApp>;
let certificate: string;
beforeAll(async () => {
  certificate = (await createAuthority()).certificate;
  app = createApp({
    config: loadConfig({ CLINICKEL_MODE: 'hub' }),
    logger: createLogger('error'),
    localTls: {
      authorityCertificate: certificate,
      port: () => 3443,
      names: () => ({
        dnsNames: ['reception.local', 'localhost'],
        ips: ['192.168.1.9', '127.0.0.1'],
      }),
    },
  });
});

/** As the Node server hands a request over: the connection is what says where it came from. */
const from = (remoteAddress: string, encrypted = false) => ({
  incoming: { socket: { remoteAddress, encrypted } },
});

describe('clinic data over the Wi-Fi', () => {
  const status = async (path: string, env?: object) => (await app.request(path, {}, env)).status;

  it('is refused to another device without encryption', async () => {
    expect(await status('/api/anything', from('192.168.1.20'))).toBe(403);
    expect(await status('/api/anything', from('::ffff:192.168.1.20'))).toBe(403);
    // Unknown connections are treated as another device.
    expect(await status('/api/anything')).toBe(403);
  });

  it('is not unlocked by what a request claims', async () => {
    const claim = await app.request(
      'https://localhost/api/anything',
      { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '127.0.0.1' } },
      from('192.168.1.20'),
    );
    expect(claim.status).toBe(403);
  });

  it('passes over HTTPS, and on the hub computer itself', async () => {
    // 404, not 403: there is no such route, but the request was let through.
    expect(await status('/api/anything', from('192.168.1.20', true))).toBe(404);
    expect(await status('/api/anything', from('127.0.0.1'))).toBe(404);
    expect(await status('/api/anything', from('::1'))).toBe(404);
  });
});

describe('setting up a device', () => {
  it('gets the authority certificate over plain HTTP, never its key', async () => {
    const response = await app.request('/connect/clinickel-ca.crt', {}, from('192.168.1.20'));
    expect(response.headers.get('content-type')).toBe('application/x-x509-ca-cert');
    const sent = new X509Certificate(Buffer.from(await response.arrayBuffer()));
    expect(sent.fingerprint256).toBe(new X509Certificate(certificate).fingerprint256);
  });

  it('is told the secure addresses and the fingerprint to compare', async () => {
    const response = await app.request('/connect/info.json', {}, from('192.168.1.20'));
    expect(await response.json()).toEqual({
      secureUrls: ['https://reception.local:3443', 'https://192.168.1.9:3443'],
      fingerprint: new X509Certificate(certificate).fingerprint256,
    });
  });
});
