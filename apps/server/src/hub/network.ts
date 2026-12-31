/** The names and addresses under which clinic devices can reach this hub. */
import { hostname, networkInterfaces } from 'node:os';

export interface HubNames {
  dnsNames: string[];
  ips: string[];
}

/** IPv4 ranges that exist only inside a building. The certificate authority may name no others. */
export const LOCAL_RANGES = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
] as const;

function toNumber(ip: string): number {
  return ip.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

export function isLocalAddress(ip: string): boolean {
  return LOCAL_RANGES.some((range) => {
    const [base = '', bits] = range.split('/');
    const size = 2 ** (32 - Number(bits));
    return Math.floor(toNumber(ip) / size) === Math.floor(toNumber(base) / size);
  });
}

type Interfaces = ReturnType<typeof networkInterfaces>;

export function hubNames(
  computer: string = hostname(),
  interfaces: Interfaces = networkInterfaces(),
): HubNames {
  // Windows and macOS answer `<computer name>.local` on the local network themselves.
  const label = computer.split('.')[0]?.toLowerCase() ?? '';
  const named = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label) && label !== 'localhost';
  const found = Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && isLocalAddress(a.address))
    .map((a) => a.address);
  // Self-assigned addresses (169.254) last: they work only on a cable between two machines.
  const lan = [...new Set(found)].sort(
    (a, b) => Number(a.startsWith('169.254.')) - Number(b.startsWith('169.254.')),
  );
  return {
    dnsNames: [...(named ? [`${label}.local`] : []), 'localhost'],
    ips: [...lan, '127.0.0.1'],
  };
}

/** What another device types: everything except the addresses that mean "this computer". */
export function addressesForDevices({ dnsNames, ips }: HubNames): string[] {
  return [...dnsNames, ...ips].filter((name) => name !== 'localhost' && name !== '127.0.0.1');
}
