/** What both desk screens read: the branches, the doctors and today's queue at one branch. */
import type { ClinicSetup } from '@clinickel/contracts';
import { QUEUE_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import type { DataState } from '@clinickel/ui';
import { useEffect, useState } from 'react';
import { get } from '../auth/api.ts';
import { useOutbox } from '../device/outbox.ts';
import { device } from '../device/store.ts';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import type { Branch } from '../setup/useClinic.ts';
import { useQueue } from './useQueue.ts';
import { useSite } from './useSite.ts';

const nothing = {};
// The same functions every time, as `useAnswer` requires.
const getClinic = (path: string) => get<{ name: string; branches: Branch[] }>(path);
const getSetup = (path: string) => get<ClinicSetup>(path);

export type Doctor = ClinicSetup['doctors'][number];

export function useDesk(roles: readonly StaffRole[]) {
  const { t } = useI18n();
  const words = t.tokens;
  const clinic = useAnswer('/api/identity/clinic', nothing, getClinic);
  const setup = useAnswer('/api/identity/setup', nothing, getSetup);
  const [chosen, setBranch] = useState('');
  const branches = clinic.answer?.branches.filter((one) => one.active) ?? [];
  const branchId = chosen || branches[0]?.id;
  const sees = allows(roles, QUEUE_PERMISSIONS.list);
  const { queue, stale, refresh } = useQueue(sees ? branchId : undefined);
  const site = useSite();

  const { owner, sent } = useOutbox();
  useEffect(() => {
    if (!queue) return;
    const patients = [...queue.entries, ...queue.expected].map((one) => one.patient);
    void device.remember(owner, patients).catch(() => undefined);
  }, [owner, queue]);
  // A token kept on this device has just been given.
  useEffect(() => {
    if (sent > 0) refresh();
  }, [sent, refresh]);

  const refused = [clinic.problem, setup.problem, stale].includes('refused');
  const data =
    clinic.answer && setup.answer && branchId && !refused && (queue || stale === undefined)
      ? {
          doctors: setup.answer.doctors,
          branchId,
          clinic: clinic.answer.name,
          branch: branches.find((one) => one.id === branchId)?.name ?? '',
        }
      : undefined;
  const state: DataState<NonNullable<typeof data>> =
    data && queue
      ? { status: 'ready', data, ...(stale && { savedCopy: words.stale }) }
      : (clinic.problem ?? setup.problem ?? stale)
        ? {
            status: 'error',
            title: words.loadFailed,
            ...(refused && { description: t.patients.refused }),
          }
        : { status: 'loading' };
  const retry = () => {
    clinic.refresh();
    setup.refresh();
    refresh();
  };

  return { state, retry, branches, setBranch, queue, current: stale === undefined, refresh, site };
}
