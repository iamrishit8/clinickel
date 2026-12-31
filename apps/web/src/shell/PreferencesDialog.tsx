import { isLocale, localeInfo, locales } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, RadioGroup, SettingsIcon, themePreferences } from '@clinickel/ui';
import { densityPreferences, type Preferences } from './preferences.ts';

/** How this device shows the app. */
export function PreferencesDialog({ preferences }: { preferences: Preferences }) {
  const { locale, t, setLocale } = useI18n();
  const words = t.preferences;
  return (
    <Dialog
      title={words.title}
      trigger={
        <Button variant="quiet" className="px-2" aria-label={words.title}>
          <SettingsIcon />
        </Button>
      }
    >
      <RadioGroup
        legend={words.language}
        options={locales.map((value) => ({ value, label: localeInfo[value].name, lang: value }))}
        value={locale}
        onChange={(value) => {
          if (isLocale(value)) setLocale(value);
        }}
      />
      <RadioGroup
        legend={words.theme}
        options={themePreferences.map((value) => ({ value, label: words.themes[value] }))}
        value={preferences.theme}
        onChange={preferences.chooseTheme}
      />
      <RadioGroup
        legend={words.spacing}
        options={densityPreferences.map((value) => ({ value, label: words.densities[value] }))}
        value={preferences.density}
        onChange={preferences.chooseDensity}
      />
    </Dialog>
  );
}
