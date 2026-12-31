/**
 * Chrome and Edge offer installation once, often before any screen has asked. The offer is kept
 * here from the moment the app starts.
 */
import { useSyncExternalStore } from 'react';

interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

let offer: InstallOffer | undefined;
const listeners = new Set<() => void>();

function set(next: InstallOffer | undefined) {
  offer = next;
  listeners.forEach((changed) => changed());
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  set(event as InstallOffer);
});
window.addEventListener('appinstalled', () => set(undefined));

export function useInstallOffer(): (() => void) | undefined {
  const current = useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => offer,
  );
  // An offer can be used once.
  return (
    current &&
    (() => {
      set(undefined);
      void current.prompt();
    })
  );
}
