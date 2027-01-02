/** Medicines a doctor has checked, from paper or dictation, put after those already written. */
import type { PageReview, UsedPage } from '@clinickel/contracts';
import { addReadLines, AppError, describeSalts } from '@clinickel/core';
import { savePrescriptionRow, type TenantTx } from '@clinickel/db';
import { asWritten, logged, type writtenFor } from './prescriptions.ts';

export async function addToPrescription(
  tx: TenantTx,
  ids: { clinicId: string; patientId: string; membershipId: string; date: string },
  /** The patient's prescriptions, as `writtenFor` gives them. */
  prescribed: Awaited<ReturnType<typeof writtenFor>>['rows'],
  read: PageReview['medicines'],
) {
  const { patientId, membershipId, date } = ids;
  const written = prescribed.find(
    (row) => row.patientId === patientId && row.membershipId === membershipId && row.date === date,
  );
  const prescription = asWritten(written);
  const lines = addReadLines(prescription.items, read);
  if (!lines) throw new AppError('validation_failed', 'The prescription would be too long.');
  if (lines.added.length > 0) {
    await savePrescriptionRow(tx, {
      ...ids,
      items: lines.items,
      advice: prescription.advice,
      overrides: prescription.overrides?.length ? prescription.overrides : null,
    });
  }
  const result: UsedPage = {
    added: lines.added.length,
    alreadyThere: lines.alreadyThere.map((line) => line.brand ?? describeSalts(line.salts)),
  };
  const audit =
    lines.added.length > 0
      ? [
          {
            entityType: 'prescription',
            entityId: patientId,
            before: logged(date, prescription),
            after: logged(date, { ...prescription, items: lines.items }),
          },
        ]
      : [];
  return { result, audit };
}
