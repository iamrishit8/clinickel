import { lazy, Suspense } from 'react';
import { useSession } from './auth/session.ts';
import { SignIn } from './auth/SignIn.tsx';
import { Connect } from './connect/Connect.tsx';
import { DoorPoster } from './queue/DoorPoster.tsx';
import { AppShell } from './shell/AppShell.tsx';
import { useHash } from './shell/routes.ts';
import { TvScreen } from './tv/TvScreen.tsx';

// Its own file, so a clinic's screens do not carry it. The service worker still keeps it.
const Gallery = lazy(() => import('./gallery/Gallery.tsx'));
const PhoneSimulator = lazy(() => import('./phone/PhoneSimulator.tsx'));

function Staff() {
  const { identity, loading, people, reachable, controls } = useSession();
  const door = /^#\/door\/([0-9a-f-]{36})$/.exec(useHash())?.[1];
  if (identity) {
    // Alone on the page, so that it prints as it is.
    if (door) return <DoorPoster branchId={door} />;
    // A fresh shell for each person, so nothing one had open is left for the next.
    return <AppShell key={identity.staffId} identity={identity} controls={controls} />;
  }
  return loading ? null : <SignIn people={people} reachable={reachable} controls={controls} />;
}

export function App() {
  const hash = useHash();
  // Over plain HTTP from another device the hub serves nothing but this screen's needs.
  if (hash === '#/connect' || !window.isSecureContext) return <Connect />;
  // A waiting-room screen is nobody's session: it is not signed in, and nobody is asked to.
  if (hash === '#/tv') return <TvScreen />;
  // The demo's stand-in for a patient's phone: their side, so nobody is signed in.
  if (hash === '#/phone') {
    return (
      <Suspense>
        <PhoneSimulator />
      </Suspense>
    );
  }
  return hash === '#/gallery' ? (
    <Suspense>
      <Gallery />
    </Suspense>
  ) : (
    <Staff />
  );
}
