import { useEffect, useRef } from 'react';

/**
 * A hidden tab stays mounted, with what was typed in it. Money may have moved in another tab, so it
 * is asked again when shown again.
 */
export function useRefreshOnReturn(active: boolean, refresh: () => void) {
  const shown = useRef(false);
  useEffect(() => {
    if (!active) return;
    if (shown.current) refresh();
    shown.current = true;
  }, [active, refresh]);
}
