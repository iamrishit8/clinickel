/**
 * Who is signed in, as the hub says. While it cannot be reached the app goes on
 * showing the last person, so that it still opens; it holds no clinic data, and
 * the hub checks every request again. Signing out works with no hub too.
 */
import type { DevicePerson, Identity, SessionState } from '@clinickel/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { device } from '../device/store.ts';
import { get, post } from './api.ts';

const CHECK_EVERY_MS = 30_000;
const IDENTITY_KEY = 'clinickel.identity';
/** A sign-out the hub has not heard of yet. */
const ENDING_KEY = 'clinickel.ending';

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Refused: it lasts until reload.
  }
}

export interface SessionControls {
  /** The hub has said who is signed in now. */
  signedIn(identity: Identity): void;
  /** `forget` also takes the person off this computer's PIN list. */
  signOut(forget: boolean): Promise<void>;
  refresh(): Promise<void>;
}

export function useSession() {
  const [identity, setIdentity] = useState(() => read<Identity>(IDENTITY_KEY));
  const [people, setPeople] = useState<DevicePerson[]>([]);
  const [reachable, setReachable] = useState(true);
  const [loading, setLoading] = useState(true);
  // An answer asked for before someone signed in or out says nothing about now.
  const changes = useRef(0);
  const ending = useRef(read<{ forget: boolean }>(ENDING_KEY));

  const keep = useCallback((next: Identity | null) => {
    setIdentity(next);
    save(IDENTITY_KEY, next);
    // Records kept on this device are for this person only. With no IndexedDB none are kept.
    void device.holdFor(next).catch(() => undefined);
  }, []);

  const finishSignOut = useCallback(async () => {
    if (!ending.current) return;
    await post('/api/auth/end', ending.current);
    ending.current = null;
    save(ENDING_KEY, null);
  }, []);

  const refresh = useCallback(async () => {
    const asked = changes.current;
    try {
      await finishSignOut();
      const state = await get<SessionState>('/api/auth/session');
      if (asked !== changes.current) return;
      keep(state.identity);
      setPeople(state.people);
      setReachable(true);
    } catch {
      setReachable(false);
    }
    setLoading(false);
  }, [finishSignOut, keep]);

  useEffect(() => {
    const now = () => void refresh();
    now();
    // So that a sign-out from the owner's screen reaches this device.
    const timer = setInterval(now, CHECK_EVERY_MS);
    window.addEventListener('focus', now);
    window.addEventListener('online', now);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', now);
      window.removeEventListener('online', now);
    };
  }, [refresh]);

  const controls = useMemo<SessionControls>(
    () => ({
      refresh,
      signedIn(next) {
        changes.current++;
        // A sign-out still waiting would end this new session.
        ending.current = null;
        save(ENDING_KEY, null);
        keep(next);
        setReachable(true);
      },
      async signOut(forget) {
        changes.current++;
        ending.current = { forget };
        save(ENDING_KEY, ending.current);
        keep(null);
        await refresh();
      },
    }),
    [refresh, keep],
  );

  return { identity, people, reachable, loading, controls };
}
