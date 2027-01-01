/** Prescriptions on the device. One is kept or replaced whole: lines are never mixed. */
import type { Prescription } from '@clinickel/contracts';
import { samePrescription } from '@clinickel/core';
import { draftsOf } from './drafts.ts';

export const prescriptions = draftsOf<Prescription>({
  table: (store) => store.db.prescriptions,
  path: '/api/prescriptions/save',
  body: (seen, prescription) => ({ seen, prescription }),
  same: samePrescription,
  rebase: (base, text, saved) =>
    samePrescription(text, base) ? { base: saved, text: saved } : { base, text },
});
