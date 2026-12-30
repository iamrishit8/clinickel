/**
 * The theme follows the system unless the user picks one. The choice is kept on the device,
 * one per user, so it applies with no network.
 */
export const themePreferences = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof themePreferences)[number];

const KEY = 'clinickel.theme';
const keyFor = (userId?: string) => (userId ? `${KEY}.${userId}` : KEY);

/** `storage` is a function because merely touching `localStorage` can throw. */
export function readThemePreference(
  storage: () => Pick<Storage, 'getItem'>,
  userId?: string,
): ThemePreference {
  try {
    const saved = storage().getItem(keyFor(userId));
    return themePreferences.find((preference) => preference === saved) ?? 'system';
  } catch {
    return 'system';
  }
}

/** Returns false when the device refuses to store it: the choice then lasts until reload. */
export function saveThemePreference(
  storage: () => Pick<Storage, 'setItem'>,
  preference: ThemePreference,
  userId?: string,
): boolean {
  try {
    storage().setItem(keyFor(userId), preference);
    return true;
  } catch {
    return false;
  }
}

export function applyThemePreference(
  root: Pick<Element, 'setAttribute' | 'removeAttribute'>,
  preference: ThemePreference,
): void {
  if (preference === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', preference);
}
