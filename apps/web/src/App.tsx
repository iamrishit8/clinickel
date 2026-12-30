import { lazy, Suspense } from 'react';
import { AppShell } from './shell/AppShell.tsx';
import { useHash } from './shell/routes.ts';

// Its own file, so a clinic's screens do not carry it. The service worker still keeps it.
const Gallery = lazy(() => import('./gallery/Gallery.tsx'));

export function App() {
  return useHash() === '#/gallery' ? (
    <Suspense>
      <Gallery />
    </Suspense>
  ) : (
    <AppShell />
  );
}
