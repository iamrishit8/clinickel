/**
 * Pages of the audit log, straight from the hub and kept only in memory: nothing of it is stored
 * on the device. With the hub out of reach, what is on screen stays and says it is not fresh.
 */
import type { AuditEntry, AuditFilter, AuditPage } from '@clinickel/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, get } from '../auth/api.ts';

export type Filter = Omit<AuditFilter, 'before'>;

interface State {
  page: AuditPage | undefined;
  loading: boolean;
  problem: 'unreachable' | 'refused' | 'failed' | undefined;
}

const addressOf = (filter: Filter, before?: number) => {
  const query = new URLSearchParams(
    Object.entries({ ...filter, before })
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => [key, String(value)]),
  );
  return `/api/audit/entries?${query.toString()}`;
};

export function useAuditLog(filter: Filter) {
  const [state, setState] = useState<State>({ page: undefined, loading: true, problem: undefined });
  // Only the latest request may answer: an earlier one belongs to filters since changed.
  const latest = useRef(0);

  const load = useCallback(
    async (earlier?: AuditEntry[], before?: number) => {
      const asked = ++latest.current;
      setState((now) => ({ ...now, loading: true, problem: undefined }));
      try {
        const page = await get<AuditPage>(addressOf(filter, before));
        if (asked !== latest.current) return;
        const entries = [...(earlier ?? []), ...page.entries];
        setState({ page: { ...page, entries }, loading: false, problem: undefined });
      } catch (thrown) {
        if (asked !== latest.current) return;
        const code = thrown instanceof ApiError ? thrown.code : 'internal';
        const problem =
          code === 'unreachable'
            ? 'unreachable'
            : code === 'forbidden' || code === 'unauthenticated'
              ? 'refused'
              : 'failed';
        // A refusal takes what was shown off the screen.
        setState((now) => ({
          page: problem === 'refused' ? undefined : now.page,
          loading: false,
          problem,
        }));
      }
    },
    [filter],
  );

  useEffect(() => {
    // Entries of the old filters must not stand under the new ones.
    setState({ page: undefined, loading: true, problem: undefined });
    void load();
  }, [load]);

  return {
    ...state,
    refresh: () => void load(),
    older: () => {
      const { page } = state;
      if (page?.next) void load(page.entries, page.next);
    },
  };
}
