/** Choices saved on this device, so they apply with no network. */
import type { StaffRole } from '@clinickel/core';
import {
  applyThemePreference,
  readThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '@clinickel/ui';
import { useEffect, useState } from 'react';

export const densityPreferences = ['auto', 'comfortable', 'compact'] as const;
export type DensityPreference = (typeof densityPreferences)[number];

const DENSITY_KEY = 'clinickel.density';

/** Compact for doctors and pharmacy, comfortable for everyone else, unless chosen. */
export function densityFor(roles: readonly StaffRole[], preference: DensityPreference) {
  if (preference !== 'auto') return preference;
  return roles.includes('doctor') || roles.includes('pharmacist') ? 'compact' : 'comfortable';
}

/** A saved value that is not one of `allowed`, or storage that refuses, gives the first. */
function readChoice<T extends string>(key: string, allowed: readonly [T, ...T[]]): T {
  try {
    const saved = localStorage.getItem(key);
    return allowed.find((value) => value === saved) ?? allowed[0];
  } catch {
    return allowed[0];
  }
}

function saveChoice(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Refused (private window, full disk): the choice lasts until reload.
  }
}

/**
 * The theme belongs to the device, so that the sign-in screen has it. Spacing belongs to the
 * person, who may share the device.
 */
export function usePreferences(userId: string, roles: readonly StaffRole[]) {
  const densityKey = `${DENSITY_KEY}.${userId}`;
  const [theme, setTheme] = useState<ThemePreference>(() =>
    readThemePreference(() => localStorage),
  );
  const [density, setDensity] = useState(() => readChoice(densityKey, densityPreferences));
  const applied = densityFor(roles, density);

  // On <html>, so that dialogs, menus and toasts share it.
  useEffect(() => {
    document.documentElement.dataset.density = applied;
    return () => {
      delete document.documentElement.dataset.density;
    };
  }, [applied]);

  return {
    theme,
    density,
    chooseTheme(next: ThemePreference) {
      setTheme(next);
      applyThemePreference(document.documentElement, next);
      saveThemePreference(() => localStorage, next);
    },
    chooseDensity(next: DensityPreference) {
      setDensity(next);
      saveChoice(densityKey, next);
    },
  };
}

export type Preferences = ReturnType<typeof usePreferences>;
