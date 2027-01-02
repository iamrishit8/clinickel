import {
  VITAL_LIMITS,
  VITAL_MEASURES,
  type PatientSummary,
  type VitalMeasure,
} from '@clinickel/contracts';
import {
  ageInDays,
  emptyVitals,
  LENGTH_UNDER_DAYS,
  newId,
  readVital,
  todayInIndia,
} from '@clinickel/core';
import { formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField, useToast } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { useOutbox } from '../device/outbox.ts';

/** Head circumference is followed in the first five years. */
const HEAD_UNDER_DAYS = 1827;

/**
 * Every reading goes to the device first and from there to the hub, so it is taken the same way
 * with or without it.
 */
export function VitalsForm({
  patient,
  connected,
  onDone,
}: {
  patient: PatientSummary;
  connected: boolean;
  onDone: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.vitals;
  const toast = useToast();
  const { add } = useOutbox();
  const [typed, setTyped] = useState<Partial<Record<VitalMeasure, string>>>({});
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  const age = patient.dateOfBirth
    ? ageInDays(patient.dateOfBirth, todayInIndia(new Date()))
    : undefined;
  const asked = VITAL_MEASURES.filter(
    (key) => key !== 'headCm' || (age !== undefined && age < HEAD_UNDER_DAYS),
  );
  const values = emptyVitals();
  const bad = new Set<VitalMeasure>();
  for (const key of asked) {
    const value = readVital(key, typed[key] ?? '');
    if (value === undefined) bad.add(key);
    else values[key] = value;
  }
  const { systolic, diastolic } = values;
  const pressureProblem =
    bad.has('systolic') || bad.has('diastolic')
      ? undefined
      : (systolic === null) !== (diastolic === null)
        ? words.bothPressures
        : systolic !== null && diastolic !== null && diastolic >= systolic
          ? words.pressureOrder
          : undefined;
  const nothing = bad.size === 0 && asked.every((key) => values[key] === null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (bad.size > 0 || pressureProblem || nothing) return;
    setSaving(true);
    const kept = await add({
      path: '/api/vitals/record',
      key: newId(),
      label: patient.fullName,
      body: { patientId: patient.id, takenAt: new Date().toISOString(), ...values },
    });
    setSaving(false);
    if (!kept) {
      toast.show({ tone: 'danger', title: words.notKept });
      return;
    }
    toast.show(
      connected
        ? { tone: 'success', title: words.saved }
        : { tone: 'warning', title: words.keptToSend },
    );
    onDone();
  }

  const errorFor = (key: VitalMeasure) => {
    if (!tried) return undefined;
    if (bad.has(key)) {
      const { min, max } = VITAL_LIMITS[key];
      return words.badNumber(formatNumber(locale, min), formatNumber(locale, max));
    }
    return key === 'diastolic' ? pressureProblem : undefined;
  };

  return (
    <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-3">
      <p className="text-muted">{words.recordHelp}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {asked.map((key) => (
          <TextField
            key={key}
            label={
              key === 'heightCm' && age !== undefined && age < LENGTH_UNDER_DAYS
                ? words.fields.lengthCm
                : words.fields[key]
            }
            inputMode="decimal"
            autoComplete="off"
            value={typed[key] ?? ''}
            onChange={(event) => setTyped((now) => ({ ...now, [key]: event.target.value }))}
            error={errorFor(key)}
          />
        ))}
      </div>
      {tried && nothing && (
        <p role="alert" className="text-danger">
          {words.nothing}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={saving} className="self-start">
        {words.save}
      </Button>
    </form>
  );
}
