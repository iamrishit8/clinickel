import type { ClinicSetup } from '@clinickel/contracts';
import { paiseFromRupees, rupeesFromPaise } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { EmptyState, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { SaveBar } from './SaveBar.tsx';
import type { Clinic } from './useClinic.ts';
import { useSave } from './useSave.ts';

type Doctor = ClinicSetup['doctors'][number];
type Field = 'consultation' | 'followUp' | 'days';

function DoctorFees({ doctor, onSaved }: { doctor: Doctor; onSaved: () => void }) {
  const words = useI18n().t.setup;
  const { pending, error, save, clear } = useSave(onSaved);
  const { profile } = doctor;
  const [qualifications, setQualifications] = useState(profile?.qualifications ?? '');
  // Nothing is filled in for a fee nobody has chosen.
  const [typed, setTyped] = useState<Record<Field, string>>(() => ({
    consultation: profile ? rupeesFromPaise(profile.consultationFeePaise) : '',
    followUp: profile ? rupeesFromPaise(profile.followUpFeePaise) : '',
    days: profile ? String(profile.followUpDays) : '',
  }));
  const [wrong, setWrong] = useState<Field[]>([]);
  const set = (field: Field, value: string) => {
    setTyped({ ...typed, [field]: value });
    setWrong([]);
    clear();
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    const consultationFeePaise = paiseFromRupees(typed.consultation);
    const followUpFeePaise = paiseFromRupees(typed.followUp);
    const days = /^\d{1,3}$/.test(typed.days.trim()) ? Number(typed.days) : undefined;
    const followUpDays = days !== undefined && days <= 365 ? days : undefined;
    if (
      consultationFeePaise === undefined ||
      followUpFeePaise === undefined ||
      followUpDays === undefined
    ) {
      const found: Field[] = [];
      if (consultationFeePaise === undefined) found.push('consultation');
      if (followUpFeePaise === undefined) found.push('followUp');
      if (followUpDays === undefined) found.push('days');
      return setWrong(found);
    }
    void save('/api/identity/set-doctor-profile', {
      staffId: doctor.staffId,
      qualifications,
      consultationFeePaise,
      followUpFeePaise,
      followUpDays,
    });
  }

  const problem = (field: Field, text: string) => (wrong.includes(field) ? text : undefined);
  return (
    <form
      aria-label={doctor.fullName}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={submit}
      noValidate
    >
      <h2 className="ck-user-text text-heading">{doctor.fullName}</h2>
      {!profile && <p className="text-warning">{words.noFee}</p>}
      <TextField
        label={words.qualifications}
        hint={words.qualificationsHelp}
        maxLength={200}
        value={qualifications}
        onChange={(event) => {
          setQualifications(event.target.value);
          clear();
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label={words.consultationFee}
          error={problem('consultation', words.badFee)}
          inputMode="decimal"
          required
          value={typed.consultation}
          onChange={(event) => set('consultation', event.target.value)}
        />
        <TextField
          label={words.followUpFee}
          error={problem('followUp', words.badFee)}
          inputMode="decimal"
          required
          value={typed.followUp}
          onChange={(event) => set('followUp', event.target.value)}
        />
        <TextField
          label={words.followUpDays}
          hint={words.followUpDaysHelp}
          error={problem('days', words.badDays)}
          inputMode="numeric"
          required
          value={typed.days}
          onChange={(event) => set('days', event.target.value)}
        />
      </div>
      <SaveBar pending={pending} error={error} label={words.saveFees} />
    </form>
  );
}

export function FeesStep({ clinic, refresh }: { clinic: Clinic; refresh: () => void }) {
  const words = useI18n().t.setup;
  const doctors = clinic.setup.doctors.filter((doctor) => doctor.active);
  if (doctors.length === 0) {
    return <EmptyState title={words.noDoctors} description={words.noDoctorsHelp} />;
  }
  return (
    <div className="flex flex-col gap-4">
      {doctors.map((doctor) => (
        <DoctorFees key={doctor.staffId} doctor={doctor} onSaved={refresh} />
      ))}
    </div>
  );
}
