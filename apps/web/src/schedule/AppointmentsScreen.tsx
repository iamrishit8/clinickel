/**
 * The appointment book: each day's slots, booking for a caller, what has to be moved, and the
 * holidays. Read from the hub and kept only in memory: with the hub out of reach what is on screen
 * stays, marked as earlier, and nothing is saved.
 */
import type { Appointment, ClinicSetup } from '@clinickel/contracts';
import { APPOINTMENT_PERMISSIONS, type Holiday, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { DataView, Tabs, type DataState } from '@clinickel/ui';
import { useState } from 'react';
import { BookByPhone } from '../appointments/BookByPhone.tsx';
import type { Book } from '../appointments/book.ts';
import { ToMove } from '../appointments/ToMove.tsx';
import { useFresh } from '../appointments/useFresh.ts';
import { get } from '../auth/api.ts';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import type { Branch } from '../setup/useClinic.ts';
import { DaySlots } from './DaySlots.tsx';
import { Holidays } from './Holidays.tsx';

const nothing = {};
// The same functions every time, as `useAnswer` requires.
const getClinic = (path: string) => get<{ name: string; branches: Branch[] }>(path);
const getSetup = (path: string) => get<ClinicSetup>(path);
const getHolidays = (path: string) => get<Holiday[]>(path);
const getToMove = (path: string) => get<Appointment[]>(path);

export function AppointmentsScreen({ roles }: { roles: readonly StaffRole[] }) {
  const { t } = useI18n();
  const words = t.schedule;
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((now) => now + 1);
  const may = {
    book: allows(roles, APPOINTMENT_PERMISSIONS.book),
    move: allows(roles, APPOINTMENT_PERMISSIONS.move),
    cancel: allows(roles, APPOINTMENT_PERMISSIONS.cancel),
    mark: allows(roles, APPOINTMENT_PERMISSIONS.noShow),
  };
  const sees = allows(roles, APPOINTMENT_PERMISSIONS.list);

  const clinic = useAnswer('/api/identity/clinic', nothing, getClinic);
  const setup = useAnswer('/api/identity/setup', nothing, getSetup);
  const holidays = useAnswer('/api/schedule/holidays', nothing, getHolidays);
  const toMove = useFresh(
    version,
    '/api/appointments/to-move',
    sees ? nothing : undefined,
    getToMove,
  );
  const all = [clinic, setup, holidays];
  const problems = all.map((one) => one.problem);
  const refused = problems.includes('refused');
  const problem = problems.find((one) => one !== undefined);
  const refresh = () => all.forEach((one) => one.refresh());

  const data =
    clinic.answer && setup.answer && holidays.answer && !refused
      ? { clinic: clinic.answer, setup: setup.answer, holidays: holidays.answer }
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
      {({ clinic, setup, holidays }) => {
        const branches = clinic.branches.filter((one) => one.active);
        const book: Book = {
          branches,
          doctors: setup.doctors,
          schedules: setup.schedules,
          holidays,
          may,
          version,
          changed,
        };
        const waiting = toMove.answer?.length ?? 0;
        return (
          <Tabs
            label={words.viewsLabel}
            defaultValue="day"
            onValueChange={changed}
            tabs={[
              {
                value: 'day',
                label: words.daySlots,
                content: <DaySlots book={book} sees={sees} />,
              },
              ...(may.book
                ? [
                    {
                      value: 'book',
                      label: t.appointments.bookByPhone,
                      content: <BookByPhone book={book} roles={roles} />,
                    },
                  ]
                : []),
              ...(sees
                ? [
                    {
                      value: 'move',
                      label: waiting ? t.appointments.toMoveCount(waiting) : t.appointments.toMove,
                      content: (
                        <ToMove
                          book={book}
                          appointments={toMove.answer}
                          failed={toMove.problem !== undefined}
                          onRetry={toMove.refresh}
                        />
                      ),
                    },
                  ]
                : []),
              {
                value: 'holidays',
                label: words.holidays,
                content: (
                  <Holidays
                    holidays={holidays}
                    branches={branches}
                    doctors={setup.doctors}
                    canChange={canChange}
                    onChanged={() => {
                      refresh();
                      changed();
                    }}
                  />
                ),
              },
            ]}
          />
        );
      }}
    </DataView>
  );
}
