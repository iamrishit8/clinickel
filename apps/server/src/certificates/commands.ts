/** Issuing and cancelling. Nothing issued is edited: a wrong one is cancelled and issued again. */
import { randomBytes } from 'node:crypto';
import { cancelCertificateInput, issueCertificateInput } from '@clinickel/contracts';
import {
  AppError,
  CERTIFICATE_PERMISSIONS as may,
  certificateProblem,
  todayInIndia,
  type CertificateContent,
} from '@clinickel/core';
import {
  addCancellation,
  addCertificate,
  cancellationsOf,
  currentPatients,
  findCertificate,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { sheetFor } from '../identity/sheet.ts';
import { defineCommand } from '../pipeline/command.ts';

/** The certificate in words for the log. */
const logged = (date: string, content: CertificateContent) => ({
  date,
  ...content,
});

export const issueCertificate = defineCommand({
  permission: may.issueCertificates,
  input: issueCertificateInput,
  async run({ tx, actor, input }) {
    if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
    // A merge must not move the record while it is being written to.
    await holdPatients(tx);
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const now = new Date();
    const date = todayInIndia(now);
    if (certificateProblem(input.content, date)) {
      throw new AppError('validation_failed', 'Those dates cannot be certified.');
    }
    const certificateId = await addCertificate(tx, {
      clinicId: actor.clinicId,
      patientId: patient.id,
      membershipId: actor.staffId,
      date,
      issuedAt: now,
      code: randomBytes(16).toString('base64url'),
      content: input.content,
      sheet: await sheetFor(tx, actor.staffId, patient),
    });
    return {
      result: { certificateId },
      audit: [
        { entityType: 'certificate', entityId: patient.id, after: logged(date, input.content) },
      ],
    };
  },
});

export const cancelCertificate = defineCommand({
  permission: may.cancelCertificates,
  input: cancelCertificateInput,
  async run({ tx, actor, input }) {
    if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
    await holdPatients(tx);
    const certificate = await findCertificate(tx, { id: input.certificateId });
    if (!certificate) throw new AppError('not_found', 'That certificate was not found.');
    const [patient] = await currentPatients(tx, [certificate.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const before = logged(certificate.date, certificate.content);
    // Cancelled already: the first cancellation stands.
    if ((await cancellationsOf(tx, [certificate.id])).length === 0) {
      await addCancellation(tx, {
        clinicId: actor.clinicId,
        certificateId: certificate.id,
        membershipId: actor.staffId,
        cancelledAt: new Date(),
        reason: input.reason,
      });
    }
    return {
      result: { certificateId: certificate.id },
      audit: [
        {
          entityType: 'certificate',
          entityId: patient.id,
          before,
          after: { ...before, cancelled: input.reason },
        },
      ],
    };
  },
});
