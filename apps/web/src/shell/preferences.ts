/** Choices saved on this device, so they apply with no network. */
import { STAFF_ROLES, type StaffRole } from '@clinickel/core';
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
const ROLE_KEY = 'clinickel.preview-role';

/** Compact for the doctor and pharmacy, comfortable for everyone else, unless chosen. */
export function densityFor(role: StaffRole, preference: DensityPreference) {
  if (preference !== 'auto') return preference;
  return role === 'doctor' || role === 'pharmacist' ? 'compact' : 'comfortable';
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

export function usePreferences() {
  const [theme, setTheme] = useState<ThemePreference>(() =>
    readThemePreference(() => localStorage),
  );
  const [density, setDensity] = useState(() => readChoice(DENSITY_KEY, densityPreferences));
  // Stands in for the signed-in user's role until sign-in exists (2.2).
  const [role, setRole] = useState(() => readChoice(ROLE_KEY, STAFF_ROLES));

  // On <html>, so that dialogs, menus and toasts share it.
  useEffect(() => {
    document.documentElement.dataset.density = densityFor(role, density);
  }, [role, density]);

  return {
    theme,
    density,
    role,
    chooseTheme(next: ThemePreference) {
      setTheme(next);
      applyThemePreference(document.documentElement, next);
      saveThemePreference(() => localStorage, next);
    },
    chooseDensity(next: DensityPreference) {
      setDensity(next);
      saveChoice(DENSITY_KEY, next);
    },
    chooseRole(next: StaffRole) {
      setRole(next);
      saveChoice(ROLE_KEY, next);
    },
  };
}

export type Preferences = ReturnType<typeof usePreferences>;
