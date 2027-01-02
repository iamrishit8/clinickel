/** A patient's certificates, and what the printed code confirms. Run through `query`. */
import {
  patientInput,
  verifyCertificateInput,
  type CertificateCheck,
  type Certificate,
  type Certificates,
} from '@clinickel/contracts';
import { AppError, CERTIFICATE_PERMISSIONS as may, queueCopy, todayInIndia } from '@clinickel/core';
import {
  cancellationsOf,
  certificatesFor,
  type CertificateRow,
  currentPatients,
  findCertificate,
  findClinic,
  listMemberships,
  listSyncHubs,
  patientGroup,
} from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';

/** A certificate as shown, with the first cancellation of it if there is one. */
export function shownCertificate(
  row: CertificateRow,
  cancellations: Awaited<ReturnType<typeof cancellationsOf>>,
  staff: ReadonlyMap<string, string>,
): Certificate {
  const cancelled = cancellations.find((one) => one.certificateId === row.id);
  return {
    id: row.id,
    date: row.date,
    issuedAt: row.issuedAt.toISOString(),
    code: row.code,
    content: row.content,
    sheet: row.sheet,
    cancelled: cancelled
      ? {
          at: cancelled.cancelledAt.toISOString(),
          by: staff.get(cancelled.membershipId) ?? null,
          reason: cancelled.reason,
        }
      : null,
  };
}

export const readCertificates = defineQuery({
  permission: may.readCertificates,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const records = await patientGroup(tx, patient.id);
    const rows = await certificatesFor(
      tx,
      records.map((record) => record.id),
    );
    const cancellations = await cancellationsOf(
      tx,
      rows.map((row) => row.id),
    );
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const result: Certificates = {
      today: todayInIndia(new Date()),
      certificates: rows.map((row) => shownCertificate(row, cancellations, staff)),
    };
    return { result, viewed: [{ entityType: 'certificate', entityId: patient.id }] };
  },
});

/** For whoever holds the paper: enough to compare with it, and nothing about the illness. */
export const verifyCertificate = defineQuery({
  permission: may.verifyCertificates,
  input: verifyCertificateInput,
  async run({ tx, input }) {
    const row = await findCertificate(tx, { code: input.code });
    if (!row) throw new AppError('not_found', 'No certificate has that code.');
    const clinic = await findClinic(tx);
    if (!clinic) throw new AppError('not_found', 'No certificate has that code.');
    const [cancelled] = await cancellationsOf(tx, [row.id]);
    const { behind, asOf } = queueCopy(await listSyncHubs(tx), new Date());
    const { content, sheet } = row;
    const result: CertificateCheck = {
      clinicName: clinic.name,
      kind: content.kind,
      date: row.date,
      doctor: sheet.doctor.name,
      registrationNumber: sheet.doctor.registrationNumber,
      patientName: sheet.patient.name,
      ...(content.kind === 'medical' && { restFrom: content.restFrom, restTo: content.restTo }),
      ...(content.kind === 'fitness' && { fitFrom: content.fitFrom, purpose: content.purpose }),
      cancelledOn: cancelled ? todayInIndia(cancelled.cancelledAt) : null,
      behind,
      asOf: asOf?.toISOString() ?? null,
    };
    return { result, viewed: [{ entityType: 'certificate', entityId: row.patientId }] };
  },
});
