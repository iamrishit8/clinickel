/**
 * One date at one branch: each doctor's free slots and who is booked. Which slots are free is only
 * said once the hub has answered what is taken.
 */
import type { Appointment } from '@clinickel/contracts';
import { doctorDay, momentInIndia, openSlots, type OpenSlots, type Session } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { AppointmentRow } from '../appointments/AppointmentRow.tsx';
import type { Book } from '../appointments/book.ts';
import { useFresh } from '../appointments/useFresh.ts';

function SessionSlots({
  session,
  open,
}: {
  session: Session & { slots: string[] };
  /** Undefined while what is taken is not known. */
  open: OpenSlots['sessions'][number] | undefined;
}) {
  const words = useI18n().t.schedule;
  const name = `${session.starts}–${session.ends}`;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium">{name}</h3>
      <p className="text-muted">
        {words.summary(session.slots.length, session.walkInQuota, session.onlineQuota)}
      </p>
      {open && open.free.length === 0 && <p className="text-muted">{words.noneFree}</p>}
      {(!open || open.free.length > 0) && (
        <ul
          aria-label={open ? words.freeOf(name) : words.slotsOf(name)}
          className="flex flex-wrap gap-1"
        >
          {(open ? open.free : session.slots).map((slot) => (
            <li key={slot} className="rounded-md border border-border px-2 font-mono text-label">
              {slot}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DaySlots({
  book,
  sees,
}: {
  book: Book;
  /** May read who is booked. */ sees: boolean;
}) {
  const { t, locale } = useI18n();
  const words = t.schedule;
  const [typed, setDate] = useState(() => momentInIndia(new Date()).date);
  const [chosenBranch, setBranch] = useState('');
  const { branches, schedules, holidays } = book;
  const branch = branches.find((one) => one.id === chosenBranch) ?? branches[0];
  // A date half typed, or cleared, is no date.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed : undefined;
  const day = useFresh<Appointment[]>(
    book.version,
    '/api/appointments/day',
    sees && date && branch ? { branchId: branch.id, date } : undefined,
  );
  const booked = day.answer ?? [];

  // Doctors with sessions at this branch, and any still booked here without them.
  const here = book.doctors.filter(
    (doctor) =>
      booked.some((one) => one.staffId === doctor.staffId) ||
      (doctor.active &&
        schedules.some(
          (one) =>
            one.staffId === doctor.staffId &&
            one.branchId === branch?.id &&
            one.sessions.length > 0,
        )),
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
          {day.problem && (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="text-warning">
                {day.answer ? words.bookingsEarlier : words.bookingsUnknown}
              </p>
              <Button onClick={day.refresh}>{t.appointments.retry}</Button>
            </div>
          )}
          {here.map((doctor) => {
            const place = { date, branchId: branch.id, staffId: doctor.staffId };
            const theirs = booked.filter((one) => one.staffId === doctor.staffId);
            const slots = doctorDay(schedules, holidays, place);
            const open = day.answer
              ? openSlots(schedules, holidays, place, theirs, momentInIndia(new Date()))
              : undefined;
            return (
              <section
                key={doctor.staffId}
                aria-label={doctor.fullName}
                className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <h2 className="ck-user-text text-heading">{doctor.fullName}</h2>
                {slots.holiday ? (
                  <p className="ck-user-text text-warning">{words.away(slots.holiday.reason)}</p>
                ) : slots.sessions.length === 0 ? (
                  <p className="text-muted">{words.noSessions}</p>
                ) : (
                  slots.sessions.map((session, index) => (
                    <SessionSlots
                      key={session.starts}
                      session={session}
                      open={open?.sessions[index]}
                    />
                  ))
                )}
                {theirs.length > 0 && (
                  <ul
                    aria-label={words.bookedWith(doctor.fullName)}
                    className="flex flex-col gap-2"
                  >
                    {theirs.map((one) => (
                      <AppointmentRow key={one.id} book={book} appointment={one} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
