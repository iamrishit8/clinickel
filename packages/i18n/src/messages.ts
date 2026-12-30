import { en, type Messages } from './en.ts';
import { hi } from './hi.ts';
import type { Locale } from './locales.ts';

/** Every language is part of the app, so changing it needs no network. */
export const messages: Record<Locale, Messages> = { en, hi };
