import type { ClinicSetup } from '@clinickel/contracts';
import { todayInIndia, type Holiday } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { SaveBar } from '../setup/SaveBar.tsx';
import type { Branch } from '../setup/useClinic.ts';
import { useSave } from '../setup/useSave.ts';

export interface Places {
  branches: readonly Branch[];
  doctors: ClinicSetup['doctors'];
}

function useDescribe({ branches, doctors }: Places) {
  const { t, locale } = useI18n();
  const words = t.schedule;
  return (holiday: Holiday) => {
    const who = doctors.find((one) => one.staffId === holiday.staffId)?.fullName;
    const where = branches.find((one) => one.id === holiday.branchId)?.name;
    const first = formatDate(locale, holiday.from);
    return {
      days:
        holiday.from === holiday.to ? first : words.range(first, formatDate(locale, holiday.to)),
      covers: [who ?? words.everyDoctor, branches.length > 1 ? (where ?? words.everyBranch) : '']
        .filter(Boolean)
        .join(' · '),
    };
  };
}

function AddHoliday({ branches, doctors, onSaved }: Places & { onSaved: () => void }) {
  const words = useI18n().t.schedule;
  const { pending, error, save, clear } = useSave(onSaved);
  const empty = { staffId: '', branchId: '', from: '', to: '', reason: '' };
  const [typed, setTyped] = useState(empty);
  const [checked, setChecked] = useState(false);
  const set = (changes: Partial<typeof empty>) => {
    setTyped({ ...typed, ...changes });
    setChecked(false);
    clear();
  };
  const today = todayInIndia(new Date());
  const to = typed.to || typed.from;
  const wrong = {
    from: typed.from ? undefined : words.needDate,
    to: to && (to < typed.from || to < today) ? words.badRange : undefined,
    reason: typed.reason.trim() ? undefined : words.needReason,
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (wrong.from || wrong.to || wrong.reason) return;
    const saved = await save('/api/schedule/add-holiday', {
      staffId: typed.staffId || null,
      branchId: typed.branchId || null,
      from: typed.from,
      to,
      reason: typed.reason,
    });
    if (saved) {
      setTyped(empty);
      setChecked(false);
    }
  }

  return (
    <form
      aria-label={words.addHoliday}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h2 className="text-heading">{words.addHoliday}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={words.who}
          value={typed.staffId}
          onChange={(event) => set({ staffId: event.target.value })}
          options={[
            { value: '', label: words.everyDoctor },
            ...doctors
              .filter((one) => one.active)
              .map((one) => ({ value: one.staffId, label: one.fullName })),
          ]}
        />
        {branches.length > 1 && (
          <SelectField
            label={words.branch}
            value={typed.branchId}
            onChange={(event) => set({ branchId: event.target.value })}
            options={[
              { value: '', label: words.everyBranch },
              ...branches.map((one) => ({ value: one.id, label: one.name })),
            ]}
          />
        )}
        <TextField
          label={words.firstDay}
          type="date"
          min={today}
          required
          error={checked ? wrong.from : undefined}
          value={typed.from}
          onChange={(event) => set({ from: event.target.value })}
        />
        <TextField
          label={words.lastDay}
          hint={words.lastDayHelp}
          type="date"
          min={typed.from || today}
          error={checked ? wrong.to : undefined}
          value={typed.to}
          onChange={(event) => set({ to: event.target.value })}
        />
      </div>
      <TextField
        label={words.reason}
        maxLength={100}
        required
        error={checked ? wrong.reason : undefined}
        value={typed.reason}
        onChange={(event) => set({ reason: event.target.value })}
      />
      <SaveBar pending={pending} error={error} label={words.saveHoliday} />
    </form>
  );
}

export function Holidays({
  holidays,
  branches,
  doctors,
  canChange,
  onChanged,
}: Places & { holidays: readonly Holiday[]; canChange: boolean; onChanged: () => void }) {
  const words = useI18n().t.schedule;
  const describe = useDescribe({ branches, doctors });
  const { error, save } = useSave(onChanged);
  return (
    <div className="flex flex-col gap-4">
      {holidays.length === 0 ? (
        <p className="text-muted">{words.noHolidays}</p>
      ) : (
        <ul aria-label={words.holidays} className="flex flex-col gap-2">
          {holidays.map((holiday) => {
            const { days, covers } = describe(holiday);
            return (
              <li
                key={holiday.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{days}</p>
                  <p className="ck-user-text text-muted">
                    {holiday.reason} · {covers}
                  </p>
                </div>
                {canChange && (
                  <ConfirmDialog
                    trigger={<Button variant="quiet">{words.cancelHoliday}</Button>}
                    title={words.cancelHoliday}
                    description={words.cancelAsk(holiday.reason, days)}
                    confirmLabel={words.cancelHoliday}
                    cancelLabel={words.keepHoliday}
                    onConfirm={() =>
                      void save('/api/schedule/cancel-holiday', { holidayId: holiday.id })
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {canChange && <AddHoliday branches={branches} doctors={doctors} onSaved={onChanged} />}
    </div>
  );
}
