import { X509Certificate } from 'node:crypto';
import { createServer, get } from 'node:https';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAuthority,
  issueServerCertificate,
  needsNewCertificate,
  SERVER_DAYS,
  type KeyAndCertificate,
} from './certificates.ts';
import { addressesForDevices, hubNames, isLocalAddress, type HubNames } from './network.ts';
import { loadCertificates } from './store.ts';

const NAMES: HubNames = { dnsNames: ['reception.local', 'localhost'], ips: ['127.0.0.1'] };
let authority: KeyAndCertificate;
beforeAll(async () => {
  authority = await createAuthority();
});

/** A real TLS connection by a client that trusts only the hub's authority. */
async function connect(server: KeyAndCertificate, servername: string): Promise<string> {
  const listening = createServer(
    { key: server.key, cert: server.certificate },
    (_request, answer) => answer.end('hello'),
  );
  await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve));
  const { port } = listening.address() as AddressInfo;
  try {
    return await new Promise((resolve, reject) => {
      get(
        {
          host: '127.0.0.1',
          port,
          ca: authority.certificate,
          // Sent as SNI and checked against the certificate.
          servername,
          agent: false,
        },
        (response) => {
          let body = '';
          response.on('data', (part) => (body += part));
          response.on('end', () => resolve(body));
        },
      ).on('error', reject);
    });
  } finally {
    listening.close();
  }
}

describe('the hub certificates', () => {
  it('are accepted by a client that trusts the authority', async () => {
    const server = await issueServerCertificate(authority, NAMES);
    expect(await connect(server, 'reception.local')).toBe('hello');
    const certificate = new X509Certificate(server.certificate);
    expect(certificate.checkIP('127.0.0.1')).toBe('127.0.0.1');
    const days =
      (certificate.validToDate.getTime() - certificate.validFromDate.getTime()) / 86_400_000;
    expect(days).toBeLessThanOrEqual(SERVER_DAYS);
  });

  it.each([
    ['a public name', { dnsNames: ['bank.example.com'], ips: [] }, 'bank.example.com'],
    ['a public address', { dnsNames: ['reception.local'], ips: ['8.8.8.8'] }, 'reception.local'],
  ])('cannot vouch for %s, even with the authority’s key', async (_what, names, servername) => {
    const forged = await issueServerCertificate(authority, names);
    await expect(connect(forged, servername)).rejects.toMatchObject({
      // OpenSSL's words for breaking the authority's name constraints.
      message: expect.stringContaining('permitted subtree violation'),
    });
  });

  it('are replaced for a new address or near expiry, and not otherwise', async () => {
    const server = await issueServerCertificate(authority, NAMES);
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
    expect(needsNewCertificate(server, authority, NAMES)).toBe(false);
    expect(needsNewCertificate(server, authority, { dnsNames: [], ips: ['10.0.0.7'] })).toBe(true);
    expect(needsNewCertificate(server, authority, NAMES, inDays(SERVER_DAYS - 20))).toBe(true);
    expect(needsNewCertificate(server, await createAuthority(), NAMES)).toBe(true);
    expect(needsNewCertificate({ ...server, key: 'cut short' }, authority, NAMES)).toBe(true);
  });
});

describe('the certificate store', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clinickel-tls-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('keeps one authority, and refuses to replace one that devices may trust', async () => {
    const first = await loadCertificates(dir, NAMES);
    const again = await loadCertificates(dir, NAMES);
    expect(again).toEqual(first);

    const moved = await loadCertificates(dir, { ...NAMES, ips: ['192.168.1.9'] });
    expect(moved.authority).toEqual(first.authority);
    expect(moved.server.certificate).not.toBe(first.server.certificate);

    await writeFile(join(dir, 'tls', 'server.crt'), 'cut short');
    await expect(loadCertificates(dir, NAMES)).resolves.toMatchObject({
      authority: first.authority,
    });

    await unlink(join(dir, 'tls', 'authority.key'));
    await expect(loadCertificates(dir, NAMES)).rejects.toThrow('lost its key');
  });
});

describe('the names of the hub', () => {
  const v4 = (address: string, internal = false) => ({
    address,
    internal,
    family: 'IPv4' as const,
    netmask: '255.255.255.0',
    mac: '00:00:00:00:00:00',
    cidr: null,
  });

  it('are the computer’s local name and its addresses inside the building', () => {
    const names = hubNames('Reception-PC.lan', {
      lo: [v4('127.0.0.1', true)],
      wifi: [v4('169.254.3.4'), v4('192.168.1.37')],
      mobile: [v4('100.72.0.1'), v4('49.36.1.2')],
    });
    expect(names).toEqual({
      dnsNames: ['reception-pc.local', 'localhost'],
      ips: ['192.168.1.37', '169.254.3.4', '127.0.0.1'],
    });
    expect(addressesForDevices(names)).toEqual([
      'reception-pc.local',
      '192.168.1.37',
      '169.254.3.4',
    ]);
  });

  it('leave out a computer name that is not a valid address', () => {
    expect(hubNames('Dr. Meera’s PC', {}).dnsNames).toEqual(['dr.local', 'localhost']);
    expect(hubNames('clinic_pc', {}).dnsNames).toEqual(['localhost']);
  });

  it('knows where the private ranges end', () => {
    expect(['10.255.255.255', '172.31.0.1', '192.168.0.1'].every(isLocalAddress)).toBe(true);
    expect(['11.0.0.1', '172.32.0.1', '192.169.0.1'].some(isLocalAddress)).toBe(false);
  });
});
