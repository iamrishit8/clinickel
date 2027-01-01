import type { PatientSummary } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import type { ReactNode } from 'react';
import { patientHref } from '../shell/routes.ts';
import { summaryLine } from './describe.ts';

/** A patient's name, linked to their page, and enough to tell two of that name apart. */
function PatientRow({ patient, onOpen }: { patient: PatientSummary; onOpen?: () => void }) {
  const { locale, t } = useI18n();
  return (
    <a
      href={patientHref(patient.id)}
      onClick={onOpen}
      className="flex min-h-control flex-col justify-center"
    >
      <span className="ck-user-text font-medium underline">{patient.fullName}</span>
      <span className="text-muted">{summaryLine(locale, t, patient)}</span>
    </a>
  );
}

export function PatientList({
  label,
  patients,
  onOpen,
  children,
}: {
  label: string;
  patients: PatientSummary[];
  /** For a list inside a dialog, which opening the page already behind it would not close. */
  onOpen?: () => void;
  /** What can be done with one of them. */
  children?: ((patient: PatientSummary) => ReactNode) | undefined;
}) {
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {patients.map((patient) => (
        <li
          key={patient.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
        >
          <PatientRow patient={patient} {...(onOpen && { onOpen })} />
          {children?.(patient)}
        </li>
      ))}
    </ul>
  );
}
