import { newId, periodProblems, WEEKDAYS, type OpeningPeriod } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { SaveBar } from './SaveBar.tsx';
import type { Branch, Clinic } from './useClinic.ts';
import { useSave } from './useSave.ts';

type Row = OpeningPeriod & { key: string };

const row = (day: number, opens: string, closes: string): Row => ({
  key: newId(),
  day,
  opens,
  closes,
});

function BranchHours({
  branch,
  saved,
  onSaved,
}: {
  branch: Branch;
  saved: readonly OpeningPeriod[];
  onSaved: () => void;
}) {
  const words = useI18n().t.setup;
  const { pending, error, save, clear } = useSave(onSaved);
  const [rows, setRows] = useState<Row[]>(() =>
    saved.map(({ day, opens, closes }) => row(day, opens, closes)),
  );
  const [checked, setChecked] = useState(false);

  const change = (next: Row[]) => {
    setRows(next);
    setChecked(false);
    clear();
  };
  const problems = periodProblems(rows);
  const problemOf = (index: number) => {
    const { opens = '', closes = '' } = rows[index] ?? {};
    if (!opens || !closes) return words.needTimes;
    const problem = problems.get(index);
    return problem && (problem === 'order' ? words.badOrder : words.overlap);
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (rows.some((_, index) => problemOf(index))) return;
    const periods = rows.map(({ day, opens, closes }) => ({ day, opens, closes }));
    void save('/api/identity/set-opening-hours', { branchId: branch.id, periods });
  }

  const copyMonday = () => {
    const monday = rows.filter((one) => one.day === 1);
    change([
      ...monday,
      ...[2, 3, 4, 5, 6].flatMap((day) =>
        monday.map(({ opens, closes }) => row(day, opens, closes)),
      ),
      ...rows.filter((one) => one.day === 7),
    ]);
  };

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <h2 className="text-heading">{branch.name}</h2>
      {WEEKDAYS.map((day) => {
        const name = words.days[day - 1] ?? '';
        const ofDay = rows.filter((one) => one.day === day);
        return (
          <fieldset key={day} className="flex flex-col gap-2 border-b border-border pb-3">
            <legend className="font-medium">{name}</legend>
            {ofDay.length === 0 && <p className="text-muted">{words.closed}</p>}
            {ofDay.map((period) => {
              const index = rows.indexOf(period);
              const set = (changes: Partial<Row>) =>
                change(rows.map((one) => (one === period ? { ...one, ...changes } : one)));
              return (
                <div key={period.key} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3">
                  <TextField
                    label={words.opens}
                    type="time"
                    value={period.opens}
                    onChange={(event) => set({ opens: event.target.value })}
                  />
                  <TextField
                    label={words.closes}
                    type="time"
                    value={period.closes}
                    error={checked ? problemOf(index) : undefined}
                    onChange={(event) => set({ closes: event.target.value })}
                  />
                  <Button
                    variant="quiet"
                    className="justify-self-start"
                    onClick={() => change(rows.filter((one) => one !== period))}
                  >
                    {words.removeHours}
                  </Button>
                </div>
              );
            })}
            {ofDay.length < 4 && (
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    change([
                      ...rows,
                      ofDay.length === 0 ? row(day, '09:00', '13:00') : row(day, '17:00', '20:00'),
                    ])
                  }
                >
                  {words.addHours}
                </Button>
                {day === 1 && ofDay.length > 0 && (
                  <Button variant="quiet" onClick={copyMonday}>
                    {words.copyMonday}
                  </Button>
                )}
              </div>
            )}
          </fieldset>
        );
      })}
      <SaveBar pending={pending} error={error} label={words.saveHours(branch.name)} />
    </form>
  );
}

export function HoursStep({ clinic, refresh }: { clinic: Clinic; refresh: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      {clinic.branches
        .filter((branch) => branch.active)
        .map((branch) => (
          <BranchHours
            key={branch.id}
            branch={branch}
            saved={clinic.setup.hours.filter((period) => period.branchId === branch.id)}
            onSaved={refresh}
          />
        ))}
    </div>
  );
}
