/** Numbers, times and counted words. All of it is built into the browser, so it works offline. */
import { localeInfo, type Locale } from './locales.ts';

/** Grouped the Indian way (1,25,000), in the digits used on bills and prescriptions. */
export function formatNumber(locale: Locale, value: number) {
  return value.toLocaleString(localeInfo[locale].formats);
}

/** Rupees from paise, such as ₹1,25,000 or ₹59.50. */
export function formatMoney(locale: Locale, paise: number) {
  return (paise / 100).toLocaleString(localeInfo[locale].formats, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
  });
}

export function formatTime(locale: Locale, time: Date) {
  return time.toLocaleTimeString(localeInfo[locale].formats);
}

/** Date and time as they are at the clinic, whatever the device's time zone is set to. */
/** A date with no time, written as `YYYY-MM-DD`: the same day wherever it is read. */
export function formatDate(locale: Locale, date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(localeInfo[locale].formats, {
    timeZone: 'UTC',
    dateStyle: 'medium',
  });
}

export function formatDateTime(locale: Locale, time: Date) {
  return time.toLocaleString(localeInfo[locale].formats, {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export interface PluralForms {
  one: string;
  other: string;
}

/** `#` stands for the count. Languages differ on which counts take `one`: Hindi includes 0. */
export function plural(locale: Locale, count: number, forms: PluralForms) {
  const form = new Intl.PluralRules(localeInfo[locale].formats).select(count);
  return forms[form === 'one' ? 'one' : 'other'].replace('#', formatNumber(locale, count));
}
