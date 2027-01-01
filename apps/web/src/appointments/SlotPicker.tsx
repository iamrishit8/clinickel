/**
 * Choosing a free time: branch, doctor, date, slot. Free slots are shown only once the hub has
 * said what is taken; without that answer none is claimed to be free.
 */
import type { Appointment } from '@clinickel/contracts';
import { lastBookableDate, momentInIndia, openSlots } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import type { Book } from './book.ts';
import { useFresh } from './useFresh.ts';

export interface Choice {
  branchId: string;
  staffId: string;
  date: string;
  /** Empty until a slot is chosen. */
  time: string;
}

/** The first branch and doctor with a week, today. */
export function firstChoice({ branches, doctors, schedules }: Book): Choice {
  const week = schedules.find(
    (one) => one.sessions.length > 0 && branches.some((branch) => branch.id === one.branchId),
  );
  return {
    branchId: week?.branchId ?? branches[0]?.id ?? '',
    staffId: week?.staffId ?? doctors[0]?.staffId ?? '',
    date: momentInIndia(new Date()).date,
    time: '',
  };
}

export function SlotPicker({
  book,
  choice,
  onChange,
  moving,
}: {
  book: Book;
  choice: Choice;
  onChange: (choice: Choice) => void;
  /** The appointment being moved, whose own slot is free to it. */
  moving?: string;
}) {
  const words = useI18n().t.appointments;
  const { branchId, staffId, date, time } = choice;
  const whole = /^\d{4}-\d{2}-\d{2}$/.test(date) && branchId !== '';
  const day = useFresh<Appointment[]>(
    book.version,
    '/api/appointments/day',
    whole ? { branchId, date } : undefined,
  );
  const doctors = book.doctors.filter(
    (doctor) =>
      doctor.active &&
      book.schedules.some((one) => one.staffId === doctor.staffId && one.branchId === branchId),
  );
  const now = momentInIndia(new Date());
  // One who does not sit here is not chosen, so nothing is said about their times.
  const chosen = doctors.some((one) => one.staffId === staffId);
  const open =
    chosen && whole && day.answer && !day.problem
      ? openSlots(
          book.schedules,
          book.holidays,
          { date, branchId, staffId },
          day.answer.filter((one) => one.staffId === staffId && one.id !== moving),
          now,
        )
      : undefined;
  const free = open?.sessions.flatMap((session) => session.free) ?? [];
  const set = (changes: Partial<Choice>) => onChange({ ...choice, time: '', ...changes });

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {book.branches.length > 1 && (
          <SelectField
            label={words.branch}
            value={branchId}
            onChange={(event) => set({ branchId: event.target.value })}
            options={book.branches.map((one) => ({ value: one.id, label: one.name }))}
          />
        )}
        <SelectField
          label={words.doctor}
          placeholder={words.chooseDoctor}
          value={chosen ? staffId : ''}
          onChange={(event) => set({ staffId: event.target.value })}
          options={doctors.map((one) => ({ value: one.staffId, label: one.fullName }))}
        />
        <TextField
          label={words.date}
          type="date"
          min={now.date}
          max={lastBookableDate(now.date)}
          value={date}
          onChange={(event) => set({ date: event.target.value })}
        />
      </div>
      {day.problem ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-warning">
            {words.slotsUnknown}
          </p>
          <Button onClick={day.refresh}>{words.retry}</Button>
        </div>
      ) : open?.holiday ? (
        <p className="ck-user-text text-warning">{words.away(open.holiday.reason)}</p>
      ) : open && free.length === 0 ? (
        <p className="text-muted">{words.noneFree}</p>
      ) : (
        open && (
          <div role="group" aria-label={words.freeTimes} className="flex flex-wrap gap-2">
            {free.map((slot) => (
              <Button
                key={slot}
                variant={slot === time ? 'primary' : 'secondary'}
                aria-pressed={slot === time}
                className="font-mono"
                onClick={() => set({ time: slot })}
              >
                {slot}
              </Button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
