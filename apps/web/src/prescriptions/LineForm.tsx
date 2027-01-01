/** How one medicine is to be taken. Enter in any field adds the line; Escape leaves it. */
import {
  FOOD_TIMINGS,
  MAX_DOSE,
  MAX_FREQUENCY,
  MAX_INSTRUCTIONS,
  type PrescriptionLine,
} from '@clinickel/contracts';
import { describeSalts, lineProblems, readDuration, readFrequency } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { durationInWords, durationTyped, medicineName, whenInWords } from './describe.ts';

export function LineForm({
  line,
  filled = false,
  saveLabel,
  onSave,
  onCancel,
}: {
  line: PrescriptionLine;
  /** Filled from what the doctor usually writes, not from anything said about this patient. */
  filled?: boolean;
  saveLabel: string;
  onSave: (line: PrescriptionLine) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const words = t.prescriptions;
  const [dose, setDose] = useState(line.dose);
  const [frequency, setFrequency] = useState(line.frequency);
  const [food, setFood] = useState(line.food ?? '');
  const [duration, setDuration] = useState(durationTyped(line.duration));
  const [instructions, setInstructions] = useState(line.instructions);
  const [tried, setTried] = useState(false);

  const lasting = readDuration(duration);
  const typed = { ...line, dose: dose.trim(), frequency: frequency.trim() };
  const problems = lineProblems(typed);
  const shown = (...of: typeof problems) =>
    tried ? problems.find((problem) => of.includes(problem)) : undefined;
  const doseProblem = shown('dose_needed', 'dose_unit', 'dose_twice');
  const whenProblem = shown('when_needed', 'when_unclear');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (problems.length > 0 || lasting === undefined) {
      const name = problems.some((one) => one.startsWith('dose'))
        ? 'dose'
        : problems.length > 0
          ? 'frequency'
          : 'duration';
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${name}"]`)?.focus();
      return;
    }
    onSave({
      ...typed,
      frequency: readFrequency(frequency)?.written ?? typed.frequency,
      food: FOOD_TIMINGS.find((one) => one === food) ?? null,
      duration: lasting,
      instructions: instructions.trim(),
    });
  }

  const salts = describeSalts(line.salts);
  return (
    <form
      noValidate
      aria-label={medicineName(line)}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
        // A list does not send its form on Enter as a box does.
        if (event.key === 'Enter' && event.target instanceof HTMLSelectElement) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}
      className="flex flex-col gap-2 rounded-lg border-2 border-border-strong p-3"
    >
      <p className="ck-user-text font-medium">
        {medicineName(line)}
        {line.form && (
          <span className="font-normal text-muted"> · {t.medicines.forms[line.form]}</span>
        )}
      </p>
      {line.brand && salts && <p className="ck-user-text text-muted">{salts}</p>}
      {line.salts.length === 0 && <p className="text-warning">{words.typedName}</p>}
      {filled && <p className="text-warning">{words.filled}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <TextField
          name="dose"
          label={words.dose}
          hint={words.doseHint}
          maxLength={MAX_DOSE}
          autoComplete="off"
          autoFocus
          // What was filled in is replaced by typing, and kept by Enter.
          onFocus={(event) => filled && event.target.select()}
          value={dose}
          error={doseProblem && words.problems[doseProblem]}
          onChange={(event) => setDose(event.target.value)}
        />
        <TextField
          name="frequency"
          label={words.when}
          hint={whenInWords(t, frequency) ?? words.whenHint}
          maxLength={MAX_FREQUENCY}
          autoComplete="off"
          autoCapitalize="none"
          value={frequency}
          error={whenProblem && words.problems[whenProblem]}
          onChange={(event) => setFrequency(event.target.value)}
        />
        <SelectField
          label={words.withFood}
          value={food}
          options={[
            { value: '', label: words.foodUnsaid },
            ...FOOD_TIMINGS.map((value) => ({ value, label: words.food[value] })),
          ]}
          onChange={(event) => setFood(event.target.value)}
        />
        <TextField
          name="duration"
          label={words.duration}
          hint={durationInWords(t, lasting ?? null) ?? words.durationHint}
          maxLength={20}
          autoComplete="off"
          autoCapitalize="none"
          value={duration}
          error={tried && lasting === undefined ? words.problems.duration : undefined}
          onChange={(event) => setDuration(event.target.value)}
        />
      </div>
      <TextField
        label={words.instructions}
        maxLength={MAX_INSTRUCTIONS}
        autoComplete="off"
        value={instructions}
        onChange={(event) => setInstructions(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary">
          {saveLabel}
        </Button>
        <Button onClick={onCancel}>{t.ui.cancel}</Button>
      </div>
    </form>
  );
}
