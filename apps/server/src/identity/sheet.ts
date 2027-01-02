/**
 * The letterhead, doctor and patient as they stand, copied into a signed document so that a
 * reprint says what was issued.
 */
import { AppError } from '@clinickel/core';
import type { CertificateSheet } from '@clinickel/core';
import {
  findClinic,
  findLetterhead,
  findMembership,
  listBranches,
  listDoctorProfiles,
  type PatientRow,
  type TenantTx,
} from '@clinickel/db';

export async function sheetFor(
  tx: TenantTx,
  staffId: string,
  patient: PatientRow,
): Promise<CertificateSheet> {
  const clinic = await findClinic(tx);
  const doctor = await findMembership(tx, staffId);
  if (!clinic || !doctor?.registrationNumber) {
    throw new AppError('validation_failed', 'A registration number is needed to sign.');
  }
  const letterhead = await findLetterhead(tx);
  const profile = (await listDoctorProfiles(tx)).find((one) => one.staffId === staffId);
  return {
    clinic: {
      name: clinic.name,
      tagline: letterhead?.tagline ?? null,
      footer: letterhead?.footer ?? null,
    },
    branches: (await listBranches(tx))
      .filter((branch) => branch.active)
      .map(({ name, address, city, state, pinCode, phone }) => ({
        name,
        address,
        city,
        state,
        pinCode,
        phone,
      })),
    doctor: {
      name: doctor.fullName,
      registrationNumber: doctor.registrationNumber,
      qualifications: profile?.qualifications ?? null,
    },
    patient: {
      name: patient.fullName,
      sex: patient.sex,
      dateOfBirth: patient.dateOfBirth,
      dateOfBirthEstimated: patient.dateOfBirthEstimated,
    },
  };
}
