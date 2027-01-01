import { SETUP_STEPS, setupProgress, type SetupStep } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Tabs } from '@clinickel/ui';
import { useState } from 'react';
import { ScheduleStep } from '../schedule/ScheduleStep.tsx';
import { ClinicData } from './ClinicData.tsx';
import { ClinicStep } from './ClinicStep.tsx';
import { FeesStep } from './FeesStep.tsx';
import { HoursStep } from './HoursStep.tsx';
import { LetterheadStep } from './LetterheadStep.tsx';
import { StaffList } from './StaffList.tsx';
import type { Clinic } from './useClinic.ts';

function Wizard({
  clinic,
  refresh,
  staffId,
}: {
  clinic: Clinic;
  refresh: () => void;
  staffId: string;
}) {
  const words = useI18n().t.setup;
  const [step, setStep] = useState<SetupStep>('clinic');
  const done = setupProgress({ branches: clinic.branches, ...clinic.setup });
  const left = SETUP_STEPS.filter((one) => !done[one]);
  const at = SETUP_STEPS.indexOf(step);
  const previous = SETUP_STEPS[at - 1];
  const next = SETUP_STEPS[at + 1];
  const content = {
    clinic: <ClinicStep clinic={clinic} refresh={refresh} />,
    hours: <HoursStep clinic={clinic} refresh={refresh} />,
    doctors: <StaffList clinic={clinic} staffId={staffId} refresh={refresh} doctorsOnly />,
    fees: <FeesStep clinic={clinic} refresh={refresh} />,
    schedule: <ScheduleStep clinic={clinic} refresh={refresh} />,
    letterhead: <LetterheadStep clinic={clinic} refresh={refresh} />,
  };
  return (
    <div className="flex flex-col gap-3">
      <p role="status">
        {left.length === 0
          ? words.allDone
          : words.stillToDo(left.map((one) => words.steps[one]).join(', '))}
      </p>
      <Tabs
        label={words.stepsLabel}
        value={step}
        onValueChange={(value) => setStep(value as SetupStep)}
        tabs={SETUP_STEPS.map((value) => ({
          value,
          label: words.steps[value],
          content: content[value],
        }))}
      />
      <div className="flex justify-between gap-3">
        {previous ? (
          <Button onClick={() => setStep(previous)}>{words.back(words.steps[previous])}</Button>
        ) : (
          <span />
        )}
        {next && <Button onClick={() => setStep(next)}>{words.next(words.steps[next])}</Button>}
      </div>
    </div>
  );
}

/** Setting the clinic up, step by step. Any step can be opened again later to change it. */
export function SetupScreen({ staffId }: { staffId: string }) {
  return (
    <ClinicData>
      {(clinic, refresh) => <Wizard clinic={clinic} refresh={refresh} staffId={staffId} />}
    </ClinicData>
  );
}
