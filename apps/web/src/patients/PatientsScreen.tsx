import type { StaffRole } from '@clinickel/core';
import type { RefObject } from 'react';
import { PatientPage } from './PatientPage.tsx';
import { PatientSearch } from './PatientSearch.tsx';

export function PatientsScreen({
  patientId,
  roles,
  remembered,
}: {
  patientId: string | undefined;
  roles: readonly StaffRole[];
  remembered: RefObject<string>;
}) {
  return patientId ? (
    <PatientPage patientId={patientId} roles={roles} />
  ) : (
    <PatientSearch roles={roles} remembered={remembered} />
  );
}
