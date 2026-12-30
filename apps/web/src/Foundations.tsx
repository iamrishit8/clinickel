/** A specimen of the tokens and type. The component gallery (1.5) and app shell (1.4) replace it. */
import {
  applyThemePreference,
  colorTokens,
  RadioGroup,
  readThemePreference,
  saveThemePreference,
  themePreferences,
  type ThemePreference,
} from '@clinickel/ui';
import { useEffect, useState } from 'react';
import { Components } from './Components.tsx';
import { DataComponents } from './DataComponents.tsx';
import { scriptSamples } from './samples.ts';

const densities = ['comfortable', 'compact'] as const;
const labelled = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

export function Foundations() {
  const [theme, setTheme] = useState<ThemePreference>(() =>
    readThemePreference(() => localStorage),
  );
  const [density, setDensity] = useState<(typeof densities)[number]>('comfortable');

  // On <html>, so that dialogs, menus and toasts share it.
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  function chooseTheme(next: ThemePreference) {
    setTheme(next);
    applyThemePreference(document.documentElement, next);
    saveThemePreference(() => localStorage, next);
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-8">
      <h1 className="text-display">Clinickel foundations</h1>
      <div className="flex flex-wrap gap-6">
        <RadioGroup
          legend="Theme"
          options={labelled(themePreferences)}
          value={theme}
          onChange={chooseTheme}
        />
        <RadioGroup
          legend="Density"
          options={labelled(densities)}
          value={density}
          onChange={setDensity}
        />
      </div>

      <section className="rounded-panel border border-border bg-surface p-4">
        <h2 className="text-title">Today at the front desk</h2>
        <h3 className="text-heading">Token queue</h3>
        <p>Asha Verma, 64 years. Paracetamol 500 mg, ₹1,250.00 due.</p>
        <p className="text-muted">Muted text for secondary detail.</p>
        <p className="font-mono text-label">TOKEN A-014 · 1-0-1 × 5 DAYS</p>
      </section>

      <Components />
      <DataComponents />

      <section className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-lg bg-danger-soft p-3 text-danger">
          ⛔ Danger: allergy to penicillin
        </p>
        <p className="rounded-lg bg-warning-soft p-3 text-warning">⚠ Warning: not checked</p>
        <p className="rounded-lg bg-info-soft p-3 text-info">ℹ Information: follow-up due</p>
        <p className="rounded-lg bg-ai-soft p-3 text-ai">✦ AI draft: not yet confirmed</p>
        <p className="rounded-lg bg-panel-warm p-3">Warm panel</p>
        <p className="rounded-lg bg-panel-sage p-3">Sage panel</p>
        <p className="rounded-lg bg-panel-mist p-3">Mist panel</p>
        <p className="rounded-lg bg-inverse p-3 text-on-inverse">Dark panel</p>
      </section>

      <section aria-labelledby="scripts">
        <h2 id="scripts" className="text-title">
          Indian scripts
        </h2>
        <ul>
          {scriptSamples.map((sample) => (
            <li key={sample.lang} className="border-b border-border py-2">
              <span className="font-mono text-label uppercase text-muted">{sample.name}</span>
              <p
                lang={sample.lang}
                dir={'dir' in sample ? sample.dir : undefined}
                className="text-heading"
              >
                {sample.text}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="colours">
        <h2 id="colours" className="text-title">
          Colours
        </h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {colorTokens.map((token) => (
            <li key={token} className="flex items-center gap-2 font-mono text-label">
              <span
                className="size-8 rounded-sm border border-border-strong"
                style={{ background: `var(--ck-${token})` }}
              />
              {token}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
