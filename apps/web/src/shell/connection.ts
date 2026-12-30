import type { ReadinessReport, ServerMode } from '@clinickel/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';

/** What this device knows about the server it talks to. Internet reach is not checked. */
export type Connection =
  | { status: 'checking' }
  | { status: 'connected'; mode: ServerMode }
  /** It answers but says something it needs is not working. */
  | { status: 'faulty'; mode: ServerMode }
  | { status: 'unreachable'; network: boolean };

export const CHECK_EVERY_MS = 10_000;
const TIMEOUT_MS = 5_000;

function isReadiness(body: unknown): body is ReadinessReport {
  if (typeof body !== 'object' || body === null) return false;
  const { status, mode } = body as Record<string, unknown>;
  return (status === 'ok' || status === 'failed') && (mode === 'hub' || mode === 'cloud');
}

/** Anything but a proper answer from a Clinickel server counts as not reaching it. */
export async function checkConnection(
  fetcher: typeof fetch = fetch,
  hasNetwork: () => boolean = () => navigator.onLine,
): Promise<Connection> {
  try {
    const response = await fetcher('/health/ready', {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body: unknown = await response.json();
    if (isReadiness(body)) {
      return { status: body.status === 'ok' ? 'connected' : 'faulty', mode: body.mode };
    }
  } catch {
    // Refused, timed out or not our answer: the same thing to the person using it.
  }
  return { status: 'unreachable', network: hasNetwork() };
}

export function useConnection() {
  const [connection, setConnection] = useState<Connection>({ status: 'checking' });
  const [checkedAt, setCheckedAt] = useState<Date>();

  const latest = useRef(0);

  const check = useCallback(async () => {
    const started = ++latest.current;
    const result = await checkConnection();
    // A slow check that has been overtaken must not replace newer news with older.
    if (started !== latest.current) return;
    setConnection(result);
    setCheckedAt(new Date());
  }, []);

  useEffect(() => {
    const now = () => void check();
    now();
    const timer = setInterval(now, CHECK_EVERY_MS);
    // Waking a phone or rejoining Wi-Fi should not wait for the next tick.
    const events = ['online', 'offline', 'focus'];
    for (const event of events) window.addEventListener(event, now);
    return () => {
      clearInterval(timer);
      for (const event of events) window.removeEventListener(event, now);
    };
  }, [check]);

  return { connection, checkedAt, check };
}
