/** The languages the interface is written in. A new one needs its catalogue in `messages.ts`. */
export const locales = ['en', 'hi'] as const;
export type Locale = (typeof locales)[number];

export const localeInfo: Record<Locale, { name: string; formats: string }> = {
  // Each language is named in itself, so someone who reads only that one can find it.
  en: { name: 'English', formats: 'en-IN' },
  hi: { name: 'हिन्दी', formats: 'hi-IN' },
};

const KEY = 'clinickel.language';

export function isLocale(value: unknown): value is Locale {
  return locales.some((locale) => locale === value);
}

/**
 * The language chosen on this device, else the first of the device's languages that we have,
 * else English. Storage that refuses counts as nothing chosen.
 */
export function readLocale(
  getStorage: () => Pick<Storage, 'getItem'>,
  deviceLanguages: readonly string[],
): Locale {
  try {
    const saved = getStorage().getItem(KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Fall through to the device's languages.
  }
  return deviceLanguages.map((tag) => tag.toLowerCase().split('-')[0]).find(isLocale) ?? 'en';
}

export function saveLocale(getStorage: () => Pick<Storage, 'setItem'>, locale: Locale) {
  try {
    getStorage().setItem(KEY, locale);
  } catch {
    // Refused (private window, full disk): the choice lasts until reload.
  }
}
