import '@clinickel/ui/styles.css';
import { I18nProvider } from '@clinickel/i18n/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { VisitApp } from './VisitApp.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('visit.html has no #root');
createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <VisitApp />
    </I18nProvider>
  </StrictMode>,
);
