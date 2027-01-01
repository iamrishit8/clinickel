import type { Prescription, PrescriptionLine, SafetyKind } from '@clinickel/contracts';
import { describeSalts } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import type { ReactNode } from 'react';
import { medicineName, takingInWords } from './describe.ts';

/** The lines as written, numbered, and the advice under them. */
export function PrescriptionLines({
  prescription,
  label,
  actions,
}: {
  prescription: Prescription;
  label?: string;
  actions?: (line: PrescriptionLine) => ReactNode;
}) {
  const { t } = useI18n();
  const words = t.prescriptions;
  const { items, advice } = prescription;
  return (
    <>
      {items.length > 0 && (
        <ol aria-label={label} className="flex flex-col gap-2">
          {items.map((line, index) => (
            <li
              key={line.id}
              className="flex flex-col gap-1 rounded-lg border border-border bg-surface px-3 py-2"
            >
              <span className="ck-user-text font-medium">
                {index + 1}. {medicineName(line)}
                {line.form && (
                  <span className="font-normal text-muted"> · {t.medicines.forms[line.form]}</span>
                )}
              </span>
              {line.brand && line.salts.length > 0 && (
                <span className="ck-user-text text-muted">{describeSalts(line.salts)}</span>
              )}
              {line.salts.length === 0 && <span className="text-warning">{words.typedName}</span>}
              <span className="ck-user-text">{takingInWords(t, line)}</span>
              {actions?.(line)}
            </li>
          ))}
        </ol>
      )}
      {prescription.overrides?.map((one) => {
        const [kind, ...about] = one.key.split(':');
        return (
          <p key={`${one.key} ${one.lines.join()}`} className="ck-user-text">
            <span className="text-muted">
              {words.safety.kinds[kind as SafetyKind]}: {about.join(':')}.{' '}
            </span>
            {words.safety.overridden(one.reason)}
          </p>
        );
      })}
      {advice && (
        <p className="ck-user-text whitespace-pre-wrap">
          <span className="text-muted">{words.advice}: </span>
          {advice}
        </p>
      )}
    </>
  );
}
