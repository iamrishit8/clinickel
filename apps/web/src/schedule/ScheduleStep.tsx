import type { SessionInput } from '@clinickel/contracts';
import { newId, sessionProblems, slotTimes, WEEKDAYS, type DoctorSchedule } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, EmptyState, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { SaveBar } from '../setup/SaveBar.tsx';
import type { Clinic } from '../setup/useClinic.ts';
import { useSave } from '../setup/useSave.ts';

type Numbers = 'slotMinutes' | 'walkInQuota' | 'onlineQuota';
/** As typed: a number may be half entered. */
type Row = { key: string; day: number; starts: string; ends: string } & Record<Numbers, string>;

const toRow = (session: SessionInput): Row => ({
  key: newId(),
  day: session.day,
  starts: session.starts,
  ends: session.ends,
  slotMinutes: String(session.slotMinutes),
  walkInQuota: String(session.walkInQuota),
  onlineQuota: String(session.onlineQuota),
});

const count = (text: string, least: number, most: number) => {
  const value = /^\d{1,3}$/.test(text.trim()) ? Number(text) : -1;
  return value >= least && value <= most ? value : undefined;
};

/** `undefined` while something is missing or is not a number that can be used. */
const toSession = ({ day, starts, ends, ...typed }: Row): SessionInput | undefined => {
  const slotMinutes = count(typed.slotMinutes, 5, 120);
  const walkInQuota = count(typed.walkInQuota, 0, 200);
  const onlineQuota = count(typed.onlineQuota, 0, 200);
  return starts &&
    ends &&
    slotMinutes !== undefined &&
    walkInQuota !== undefined &&
    onlineQuota !== undefined
    ? { day, starts, ends, slotMinutes, walkInQuota, onlineQuota }
    : undefined;
};

function Week({
  staffId,
  branchId,
  schedules,
  name,
  onSaved,
}: {
  staffId: string;
  branchId: string;
  schedules: readonly DoctorSchedule[];
  name: string;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const words = t.schedule;
  const { pending, error, save, clear } = useSave(onSaved);
  const theirs = schedules.filter((one) => one.staffId === staffId);
  const [rows, setRows] = useState<Row[]>(() =>
    theirs.filter((one) => one.branchId === branchId).flatMap((one) => one.sessions.map(toRow)),
  );
  const [checked, setChecked] = useState(false);
  const change = (next: Row[]) => {
    setRows(next);
    setChecked(false);
    clear();
  };

  const sessions = rows.map(toSession);
  // A half-typed row stands as an empty one, so that the places still line up with the rows.
  const empty = { starts: '', ends: '', slotMinutes: 0, walkInQuota: 0, onlineQuota: 0 };
  const filled = rows.map((row, index) => sessions[index] ?? { ...empty, day: row.day });
  const problems = sessionProblems(
    filled,
    theirs.filter((one) => one.branchId !== branchId).flatMap((one) => one.sessions),
  );
  const problemOf = (index: number) => {
    if (!sessions[index]) return words.incomplete;
    const problem = problems.get(index);
    return problem && words.problems[problem];
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (rows.some((_, index) => problemOf(index))) return;
    void save('/api/schedule/set-doctor-schedule', {
      staffId,
      branchId,
      sessions,
    });
  }

  const copyMonday = () => {
    const monday = rows.filter((one) => one.day === 1);
    change([
      ...monday,
      ...[2, 3, 4, 5, 6].flatMap((day) => monday.map((one) => ({ ...one, day, key: newId() }))),
      ...rows.filter((one) => one.day === 7),
    ]);
  };

  return (
    <form aria-label={name} className="flex flex-col gap-3" onSubmit={submit} noValidate>
      {WEEKDAYS.map((day) => {
        const ofDay = rows.filter((one) => one.day === day);
        const evening = ofDay.length > 0;
        return (
          <fieldset key={day} className="flex flex-col gap-2 border-b border-border pb-3">
            <legend className="font-medium">{t.setup.days[day - 1]}</legend>
            {ofDay.length === 0 && <p className="text-muted">{words.noSessions}</p>}
            {ofDay.map((session) => {
              const index = rows.indexOf(session);
              const set = (changes: Partial<Row>) =>
                change(rows.map((one) => (one === session ? { ...one, ...changes } : one)));
              const places = slotTimes(filled[index] ?? empty);
              const problem = checked ? problemOf(index) : undefined;
              return (
                <div key={session.key} className="flex flex-col gap-2">
                  <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-5">
                    <TextField
                      label={words.starts}
                      type="time"
                      value={session.starts}
                      onChange={(event) => set({ starts: event.target.value })}
                    />
                    <TextField
                      label={words.ends}
                      type="time"
                      value={session.ends}
                      onChange={(event) => set({ ends: event.target.value })}
                    />
                    {(['slotMinutes', 'walkInQuota', 'onlineQuota'] as const).map((field) => (
                      <TextField
                        key={field}
                        label={words[field]}
                        inputMode="numeric"
                        value={session[field]}
                        onChange={(event) => set({ [field]: event.target.value })}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-muted">{words.places(places.length)}</p>
                    <Button
                      variant="quiet"
                      onClick={() => change(rows.filter((one) => one !== session))}
                    >
                      {words.removeSession}
                    </Button>
                  </div>
                  {problem && (
                    <p role="alert" className="text-danger">
                      {problem}
                    </p>
                  )}
                </div>
              );
            })}
            {ofDay.length < 4 && (
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    change([
                      ...rows,
                      toRow({
                        day,
                        starts: evening ? '17:00' : '10:00',
                        ends: evening ? '20:00' : '13:00',
                        slotMinutes: 10,
                        walkInQuota: 0,
                        onlineQuota: 0,
                      }),
                    ])
                  }
                >
                  {words.addSession}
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
      <p className="text-muted">{words.quotaHelp}</p>
      <SaveBar pending={pending} error={error} label={words.saveSchedule} />
    </form>
  );
}

/** One doctor's week at one branch at a time. */
export function ScheduleStep({ clinic, refresh }: { clinic: Clinic; refresh: () => void }) {
  const { t } = useI18n();
  const words = t.schedule;
  const doctors = clinic.setup.doctors.filter((doctor) => doctor.active);
  const [chosenDoctor, setDoctor] = useState('');
  const [chosenBranch, setBranch] = useState('');
  const doctor = doctors.find((one) => one.staffId === chosenDoctor) ?? doctors[0];
  if (!doctor) {
    return <EmptyState title={t.setup.noDoctors} description={t.setup.noDoctorsHelp} />;
  }
  const member = clinic.staff.find((one) => one.id === doctor.staffId);
  const branches = clinic.branches.filter(
    (one) => one.active && (member?.branches === 'all' || member?.branches.includes(one.id)),
  );
  const branch = branches.find((one) => one.id === chosenBranch) ?? branches[0];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={words.doctor}
          value={doctor.staffId}
          onChange={(event) => setDoctor(event.target.value)}
          options={doctors.map((one) => ({ value: one.staffId, label: one.fullName }))}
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
      {branch ? (
        // A fresh form for each, so one doctor's typing is never saved as another's.
        <Week
          key={`${doctor.staffId}:${branch.id}`}
          staffId={doctor.staffId}
          branchId={branch.id}
          schedules={clinic.setup.schedules}
          name={doctor.fullName}
          onSaved={refresh}
        />
      ) : (
        <p className="text-muted">{words.noBranch}</p>
      )}
    </div>
  );
}
