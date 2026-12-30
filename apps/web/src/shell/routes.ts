import { SECTIONS, type Section } from '@clinickel/core';
import { useSyncExternalStore } from 'react';

/** Addresses live after the #, so any server, and the offline copy, can answer them. */
export const hrefFor = (section: Section) => `#/${section}`;

/** `undefined` for an address that names no section. No address at all means the start page. */
export function sectionFromHash(hash: string): Section | undefined {
  const name = hash.replace(/^#\/?/, '');
  return name === '' ? 'today' : SECTIONS.find((section) => section === name);
}

function subscribe(changed: () => void) {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

export const useHash = () => useSyncExternalStore(subscribe, () => window.location.hash);
