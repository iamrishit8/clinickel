/** One tap: the last prescription again, a template, or a medicine the doctor writes often. */
import type { Prescription, Prescriptions, PrescribingHabits } from '@clinickel/contracts';
import { describeSalts, medicineKey } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import type { ReactNode } from 'react';
import type { Problem } from '../patients/useAnswer.ts';
import { medicineName } from './describe.ts';

const FAVOURITES = 8;
/** Written once is not yet a habit. */
const FAVOURITE_AFTER = 2;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <p className="text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function QuickAdd({
  habits,
  problem,
  onRetry,
  earlier,
  adult,
  room,
  onAdd,
  onPick,
}: {
  habits: PrescribingHabits | undefined;
  problem: Problem | undefined;
  onRetry: () => void;
  /** Undefined while the hub has not said. */
  earlier: Prescriptions['earlier'] | undefined;
  /** An adult of known age, for whom usual doses are filled in. */
  adult: boolean;
  /** Another line can be put on. */
  room: boolean;
  onAdd: (source: Prescription) => void;
  onPick: (medicine: PrescribingHabits['medicines'][number]) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.prescriptions;
  const written = earlier?.filter((one) => one.prescription.items.length > 0) ?? [];
  // What was signed is what the patient was given.
  const last = written.find((one) => one.signed) ?? written[0];
  const templates = habits?.templates ?? [];
  const favourites = room
    ? (habits?.medicines ?? []).filter((one) => one.times >= FAVOURITE_AFTER).slice(0, FAVOURITES)
    : [];

  return (
    <div role="group" aria-label={words.quick} className="flex flex-col gap-2">
      {last && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => onAdd(last.prescription)}>{words.repeat}</Button>
          <span className="ck-user-text text-muted">
            {words.repeatFrom(
              [formatDate(locale, last.date), last.doctor, !last.signed && words.signing.never]
                .filter(Boolean)
                .join(', '),
            )}
          </span>
        </div>
      )}
      {templates.length > 0 && (
        <Row label={words.templates}>
          {templates.map((template) => (
            <Button key={template.id} onClick={() => onAdd(template.prescription)}>
              <span className="ck-user-text">{template.name}</span>
            </Button>
          ))}
        </Row>
      )}
      {favourites.length > 0 && (
        <Row label={words.favourites}>
          {favourites.map((medicine) => (
            <Button key={medicineKey(medicine)} onClick={() => onPick(medicine)}>
              <span className="ck-user-text">
                {medicineName(medicine)}
                {medicine.brand && medicine.salts.length > 0 && (
                  <span className="text-muted"> · {describeSalts(medicine.salts)}</span>
                )}
              </span>
            </Button>
          ))}
        </Row>
      )}
      {!adult && favourites.length > 0 && <p className="text-muted">{words.notFilled}</p>}
      {problem && problem !== 'refused' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-warning">{habits ? words.habitsKept : words.habitsUnknown}</p>
          <Button onClick={onRetry}>{words.loadAgain}</Button>
        </div>
      )}
    </div>
  );
}
