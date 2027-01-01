import { useEffect, useRef } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';

/** `useAnswer`, asked again whenever `version` moves on: after a change, or another view. */
export function useFresh<Answer>(
  version: number,
  path: string,
  body: object | undefined,
  send?: (path: string, body: unknown) => Promise<Answer>,
) {
  const asked = useAnswer<Answer>(path, body, send);
  const { refresh } = asked;
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    refresh();
  }, [version, refresh]);
  return asked;
}
