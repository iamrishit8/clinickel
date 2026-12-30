import '@clinickel/ui/styles.css';
import { I18nProvider } from '@clinickel/i18n/react';
import { applyThemePreference, readThemePreference, ToastProvider } from '@clinickel/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

// Before the first render, so a chosen theme never flashes the other one.
applyThemePreference(
  document.documentElement,
  readThemePreference(() => localStorage),
);

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </I18nProvider>
  </StrictMode>,
);

// Keeps the app on the device, so it opens with no network. Browsers allow this only over HTTPS
// or on the same computer, so other clinic devices get it with the hub's certificate (3.1).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Refused: the app still works while the hub answers.
  });
}
