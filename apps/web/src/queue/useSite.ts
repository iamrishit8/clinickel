/** Where the public pages are, asked once. Undefined while unknown or out of reach. */
import type { PublicSite } from '@clinickel/contracts';
import { useEffect, useState } from 'react';
import { get } from '../auth/api.ts';

export function useSite() {
  const [site, setSite] = useState<PublicSite>();
  useEffect(() => {
    let wanted = true;
    get<PublicSite>('/api/site').then(
      (answer) => {
        if (wanted) setSite(answer);
      },
      () => {
        // Without it no code is offered.
      },
    );
    return () => {
      wanted = false;
    };
  }, []);
  return site;
}
