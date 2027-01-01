import { doctorDay, todayInIndia, type Holiday, type Session } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField, TextField } from '@clinickel/ui';
import { useState } from 'react';
import type { Clinic } from '../setup/useClinic.ts';

function SessionSlots({ session }: { session: Session & { slots: string[] } }) {
  const words = useI18n().t.schedule;
  const name = `${session.starts}–${session.ends}`;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium">{name}</h3>
      <p className="text-muted">
        {words.summary(session.slots.length, session.walkInQuota, session.onlineQuota)}
      </p>
      <ul aria-label={words.slotsOf(name)} className="flex flex-wrap gap-1">
        {session.slots.map((slot) => (
          <li key={slot} className="rounded-md border border-border px-2 font-mono text-label">
            {slot}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What each doctor offers on one date. Appointments are booked into these slots. */
export function DaySlots({
  clinic,
  holidays,
}: {
  clinic: Omit<Clinic, 'staff'>;
  holidays: readonly Holiday[];
}) {
  const { t, locale } = useI18n();
  const words = t.schedule;
  const [typed, setDate] = useState(() => todayInIndia(new Date()));
  const [chosenBranch, setBranch] = useState('');
  const branches = clinic.branches.filter((one) => one.active);
  const branch = branches.find((one) => one.id === chosenBranch) ?? branches[0];
  const doctors = clinic.setup.doctors.filter((doctor) => doctor.active);
  // A date half typed, or cleared, is no date.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed : undefined;

  // Only doctors who have sessions at this branch belong to it.
  const here = doctors.filter((doctor) =>
    clinic.setup.schedules.some(
      (one) =>
        one.staffId === doctor.staffId && one.branchId === branch?.id && one.sessions.length > 0,
    ),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={words.date}
          type="date"
          value={typed}
          onChange={(event) => setDate(event.target.value)}
        />
        {branch && branches.length > 1 && (
          <SelectField
            label={words.branch}
            value={branch.id}
            onChange={(event) => setBranch(event.target.value)}
            options={branches.map((one) => ({ value: one.id, label: one.name }))}
          />
        )}
      </div>
      {!branch || here.length === 0 ? (
        <p className="text-muted">{words.noSchedules}</p>
      ) : !date ? (
        <p className="text-muted">{words.needDate}</p>
      ) : (
        <>
          <p role="status" className="text-muted">
            {words.showing(formatDate(locale, date))}
          </p>
          {here.map((doctor) => {
            const day = doctorDay(clinic.setup.schedules, holidays, {
              date,
              branchId: branch.id,
              staffId: doctor.staffId,
            });
            return (
              <section
                key={doctor.staffId}
                aria-label={doctor.fullName}
                className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <h2 className="ck-user-text text-heading">{doctor.fullName}</h2>
                {day.holiday ? (
                  <p className="ck-user-text text-warning">{words.away(day.holiday.reason)}</p>
                ) : day.sessions.length === 0 ? (
                  <p className="text-muted">{words.noSessions}</p>
                ) : (
                  day.sessions.map((session) => (
                    <SessionSlots key={session.starts} session={session} />
                  ))
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
