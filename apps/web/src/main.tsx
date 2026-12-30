import '@clinickel/ui/styles.css';
import { applyThemePreference, readThemePreference, ToastProvider } from '@clinickel/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Foundations } from './Foundations.tsx';

// Before the first render, so a chosen theme never flashes the other one.
applyThemePreference(
  document.documentElement,
  readThemePreference(() => localStorage),
);

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <ToastProvider>
      <Foundations />
    </ToastProvider>
  </StrictMode>,
);
