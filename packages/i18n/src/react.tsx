import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Messages } from './en.ts';
import { readLocale, saveLocale, type Locale } from './locales.ts';
import { messages } from './messages.ts';

export interface I18n {
  locale: Locale;
  /** The words of the chosen language. */
  t: Messages;
  setLocale: (locale: Locale) => void;
}

/** English without a provider, so a component can be shown or tested on its own. */
const Context = createContext<I18n>({ locale: 'en', t: messages.en, setLocale: () => {} });

/** Holds the device's language and marks the page with it, for fonts and screen readers. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setState] = useState(() => readLocale(() => localStorage, navigator.languages));

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18n>(
    () => ({
      locale,
      t: messages[locale],
      setLocale(next) {
        setState(next);
        saveLocale(() => localStorage, next);
      },
    }),
    [locale],
  );
  return <Context value={value}>{children}</Context>;
}

export const useI18n = () => useContext(Context);
