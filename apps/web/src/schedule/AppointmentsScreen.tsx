/**
 * Each day's slots, and the holidays that close them. Read from the hub and kept only in memory:
 * with the hub out of reach what is on screen stays, marked as earlier, and nothing is saved.
 */
import type { ClinicSetup } from '@clinickel/contracts';
import type { Holiday, StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { DataView, Tabs, type DataState } from '@clinickel/ui';
import { get } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import type { Branch } from '../setup/useClinic.ts';
import { DaySlots } from './DaySlots.tsx';
import { Holidays } from './Holidays.tsx';

const nothing = {};
// The same functions every time, as `useAnswer` requires.
const getClinic = (path: string) => get<{ name: string; branches: Branch[] }>(path);
const getSetup = (path: string) => get<ClinicSetup>(path);
const getHolidays = (path: string) => get<Holiday[]>(path);

export function AppointmentsScreen({ roles }: { roles: readonly StaffRole[] }) {
  const words = useI18n().t.schedule;
  const clinic = useAnswer('/api/identity/clinic', nothing, getClinic);
  const setup = useAnswer('/api/identity/setup', nothing, getSetup);
  const holidays = useAnswer('/api/schedule/holidays', nothing, getHolidays);
  const all = [clinic, setup, holidays];
  const problems = all.map((one) => one.problem);
  const refused = problems.includes('refused');
  const problem = problems.find((one) => one !== undefined);
  const refresh = () => all.forEach((one) => one.refresh());

  const data =
    clinic.answer && setup.answer && holidays.answer && !refused
      ? { clinic: { ...clinic.answer, setup: setup.answer }, holidays: holidays.answer }
      : undefined;
  const state: DataState<NonNullable<typeof data>> = data
    ? { status: 'ready', data, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.loadFailed }
      : { status: 'loading' };

  // What is shown, not what is allowed: the server decides who may change holidays.
  const canChange = roles.includes('owner') || roles.includes('receptionist');

  return (
    <DataView
      state={state}
      isEmpty={() => false}
      empty={{ title: words.loadFailed }}
      onRetry={refresh}
    >
      {({ clinic, holidays }) => (
        <Tabs
          label={words.viewsLabel}
          defaultValue="day"
          tabs={[
            {
              value: 'day',
              label: words.daySlots,
              content: <DaySlots clinic={clinic} holidays={holidays} />,
            },
            {
              value: 'holidays',
              label: words.holidays,
              content: (
                <Holidays
                  holidays={holidays}
                  branches={clinic.branches.filter((one) => one.active)}
                  doctors={clinic.setup.doctors}
                  canChange={canChange}
                  onChanged={refresh}
                />
              ),
            },
          ]}
        />
      )}
    </DataView>
  );
}
