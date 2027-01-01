import type { StaffRole } from '@clinickel/core';
import type { RefObject } from 'react';
import { PatientPage } from './PatientPage.tsx';
import { PatientSearch } from './PatientSearch.tsx';

export function PatientsScreen({
  patientId,
  roles,
  remembered,
  offline,
}: {
  offline: boolean;
  patientId: string | undefined;
  roles: readonly StaffRole[];
  remembered: RefObject<string>;
}) {
  return patientId ? (
    // Nothing of one patient's page, such as the copy kept here, may show on another's.
    <PatientPage key={patientId} patientId={patientId} roles={roles} />
  ) : (
    <PatientSearch roles={roles} remembered={remembered} offline={offline} />
  );
}
