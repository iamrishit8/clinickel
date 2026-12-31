/**
 * The hub's own certificate authority. A clinic device trusts it once, and from then on the hub
 * has real HTTPS with no internet and no public domain.
 *
 * The authority is limited to local names and addresses, and to web servers, so that its key,
 * if stolen, cannot be used to pose as a public website or to sign programs.
 */
import 'reflect-metadata';
import { createPrivateKey, KeyObject, randomBytes, webcrypto, X509Certificate } from 'node:crypto';
import { AsnConvert } from '@peculiar/asn1-schema';
import {
  GeneralName,
  GeneralSubtree,
  GeneralSubtrees,
  id_ce_nameConstraints,
  NameConstraints,
} from '@peculiar/asn1-x509';
import * as x509 from '@peculiar/x509';
import { LOCAL_RANGES, type HubNames } from './network.ts';

const DAY_MS = 86_400_000;
const AUTHORITY_DAYS = 3650;
/** Apple refuses server certificates that last longer than 825 days; this is well inside. */
export const SERVER_DAYS = 397;
const RENEW_WITHIN_DAYS = 30;
const SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

const KEY = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' } as const;

// The library's types name the browser's Crypto; Node's is the same interface.
x509.cryptoProvider.set(webcrypto as never);

export interface KeyAndCertificate {
  key: string;
  certificate: string;
}

const newKeys = () => webcrypto.subtle.generateKey(KEY, true, ['sign', 'verify']);

const toPem = (key: webcrypto.CryptoKey) =>
  KeyObject.from(key).export({ type: 'pkcs8', format: 'pem' }).toString();

const serialNumber = () => {
  const bytes = randomBytes(16);
  // Positive, and never starting with a zero byte.
  bytes.writeUInt8((bytes.readUInt8(0) & 0x7f) | 0x40, 0);
  return bytes.toString('hex');
};

/** A day's grace at the start, because a clinic device's clock may be behind. */
const validity = (now: Date, days: number) => ({
  notBefore: new Date(now.getTime() - DAY_MS),
  notAfter: new Date(now.getTime() + days * DAY_MS),
});

function nameConstraints(): x509.Extension {
  const names = [
    new GeneralName({ dNSName: 'local' }),
    new GeneralName({ dNSName: 'localhost' }),
    ...LOCAL_RANGES.map((range) => new GeneralName({ iPAddress: range })),
  ];
  const constraints = new NameConstraints({
    permittedSubtrees: new GeneralSubtrees(names.map((base) => new GeneralSubtree({ base }))),
  });
  return new x509.Extension(id_ce_nameConstraints, true, AsnConvert.serialize(constraints));
}

export async function createAuthority(now = new Date()): Promise<KeyAndCertificate> {
  const keys = await newKeys();
  // The suffix tells one hub's authority from another's in a device's list.
  const name = `CN=Clinickel Hub ${randomBytes(3).toString('hex').toUpperCase()}, O=Clinickel`;
  const certificate = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serialNumber(),
    name,
    keys,
    signingAlgorithm: SIGNING,
    ...validity(now, AUTHORITY_DAYS),
    extensions: [
      new x509.BasicConstraintsExtension(true, 0, true),
      new x509.KeyUsagesExtension(
        x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign,
        true,
      ),
      new x509.ExtendedKeyUsageExtension([SERVER_AUTH]),
      nameConstraints(),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  });
  return { key: toPem(keys.privateKey), certificate: certificate.toString('pem') };
}

export async function issueServerCertificate(
  authority: KeyAndCertificate,
  names: HubNames,
  now = new Date(),
): Promise<KeyAndCertificate> {
  const issuer = new x509.X509Certificate(authority.certificate);
  const signingKey = await webcrypto.subtle.importKey(
    'pkcs8',
    createPrivateKey(authority.key).export({ type: 'pkcs8', format: 'der' }),
    KEY,
    false,
    ['sign'],
  );
  const keys = await newKeys();
  const certificate = await x509.X509CertificateGenerator.create({
    serialNumber: serialNumber(),
    subject: 'CN=Clinickel Hub',
    issuer: issuer.subject,
    publicKey: keys.publicKey,
    signingKey,
    signingAlgorithm: SIGNING,
    ...validity(now, SERVER_DAYS - 1),
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([SERVER_AUTH]),
      new x509.SubjectAlternativeNameExtension([
        ...names.dnsNames.map((value) => ({ type: 'dns' as const, value })),
        ...names.ips.map((value) => ({ type: 'ip' as const, value })),
      ]),
      await x509.AuthorityKeyIdentifierExtension.create(issuer.publicKey),
    ],
  });
  return { key: toPem(keys.privateKey), certificate: certificate.toString('pem') };
}

/** True when the stored certificate can no longer serve: wrong issuer or key, old, or renamed. */
export function needsNewCertificate(
  current: KeyAndCertificate,
  authority: KeyAndCertificate,
  names: HubNames,
  now = new Date(),
): boolean {
  try {
    const certificate = new X509Certificate(current.certificate);
    const issuer = new X509Certificate(authority.certificate);
    return !(
      certificate.verify(issuer.publicKey) &&
      certificate.checkPrivateKey(createPrivateKey(current.key)) &&
      certificate.validFromDate <= now &&
      certificate.validToDate.getTime() - now.getTime() > RENEW_WITHIN_DAYS * DAY_MS &&
      names.dnsNames.every((name) => certificate.checkHost(name) !== undefined) &&
      names.ips.every((ip) => certificate.checkIP(ip) !== undefined)
    );
  } catch {
    // Unreadable, for example cut short by a power cut.
    return true;
  }
}
