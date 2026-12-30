import { Foundations } from './Foundations.tsx';
import { AppShell } from './shell/AppShell.tsx';
import { useHash } from './shell/routes.ts';

/** The design-system specimen has its own page until the gallery replaces it (1.5). */
export function App() {
  return useHash() === '#/specimen' ? <Foundations /> : <AppShell />;
}
