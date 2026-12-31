import { useI18n } from '@clinickel/i18n/react';
import { DataView, type DataState } from '@clinickel/ui';
import type { ReactNode } from 'react';
import { useClinic, type Clinic } from './useClinic.ts';

/** Loads the clinic once for a screen, and says so when it cannot or when it is not fresh. */
export function ClinicData({
  children,
}: {
  children: (clinic: Clinic, refresh: () => void) => ReactNode;
}) {
  const words = useI18n().t.setup;
  const { data, problem, refresh } = useClinic();
  const state: DataState<Clinic> =
    data && problem !== 'refused'
      ? { status: 'ready', data, ...(problem && { savedCopy: words.savedCopy }) }
      : problem
        ? {
            status: 'error',
            title: words.loadFailed,
            ...(problem === 'refused' && { description: words.refused }),
          }
        : { status: 'loading' };
  return (
    <DataView
      state={state}
      isEmpty={() => false}
      empty={{ title: words.loadFailed }}
      onRetry={refresh}
    >
      {(clinic) => children(clinic, refresh)}
    </DataView>
  );
}
