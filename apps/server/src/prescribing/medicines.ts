/** Searching and keeping the catalogue. Run through `query` and `execute`. */
import {
  addMedicineInput,
  removeMedicineInput,
  searchMedicinesInput,
  type ClinicMedicines,
  type Medicine,
  type MedicineSearchAnswer,
} from '@clinickel/contracts';
import {
  AppError,
  createMedicineIndex,
  describeSalts,
  MEDICINE_PERMISSIONS as may,
  medicineKey,
  newId,
  searchMedicines,
} from '@clinickel/core';
import {
  findMedicine,
  insertMedicine,
  lockClinic,
  markMedicineRemoved,
  ownMedicines,
  type MedicineRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../pipeline/command.ts';
import type { ReferenceFor } from './reference.ts';

const medicineOf = ({ id, brand, salts, form }: MedicineRow): Medicine => ({
  id,
  brand,
  salts,
  form,
  source: 'clinic',
});

export const own = async (tx: TenantTx) => (await ownMedicines(tx)).map(medicineOf);

/** As the activity log shows it. */
const recorded = ({ brand, salts, form }: Pick<Medicine, 'brand' | 'salts' | 'form'>) => ({
  brand,
  salts: describeSalts(salts),
  form,
});

export function medicineOperations(referenceFor: ReferenceFor) {
  return {
    search: defineQuery({
      permission: may.readMedicines,
      input: searchMedicinesInput,
      async run({ tx, actor, input }) {
        const reference = await referenceFor(actor);
        const indexes = [createMedicineIndex(await own(tx))];
        if (reference) indexes.push(reference.index);
        const result: MedicineSearchAnswer = {
          reference: reference?.catalogue ?? null,
          ...searchMedicines(indexes, input.text),
        };
        // No patient's record is shown.
        return { result, viewed: [] };
      },
    }),

    list: defineQuery({
      permission: may.readMedicines,
      input: z.strictObject({}),
      async run({ tx, actor }) {
        const reference = await referenceFor(actor);
        const result: ClinicMedicines = {
          reference: reference?.catalogue ?? null,
          medicines: await own(tx),
        };
        return { result, viewed: [] };
      },
    }),

    add: defineCommand({
      permission: may.addMedicine,
      input: addMedicineInput,
      async run({ tx, actor, input }) {
        if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
        // So that two people cannot add one medicine at once.
        await lockClinic(tx);
        const key = medicineKey(input);
        const reference = await referenceFor(actor);
        if (reference?.keys.has(key) || (await own(tx)).some((one) => medicineKey(one) === key)) {
          throw new AppError('conflict', 'That medicine is already in the catalogue.');
        }
        const id = newId();
        await insertMedicine(tx, {
          id,
          clinicId: actor.clinicId,
          ...input,
          addedBy: actor.staffId,
        });
        return {
          result: { id },
          audit: [{ entityType: 'medicine', entityId: id, after: recorded(input) }],
        };
      },
    }),

    remove: defineCommand({
      permission: may.removeMedicine,
      input: removeMedicineInput,
      async run({ tx, input }) {
        const medicine = await findMedicine(tx, input.medicineId);
        if (!medicine) throw new AppError('not_found', 'That medicine was not found.');
        if (medicine.removedAt) {
          throw new AppError('conflict', 'That medicine has already been taken off the list.');
        }
        await markMedicineRemoved(tx, medicine.id, new Date());
        return {
          result: null,
          audit: [{ entityType: 'medicine', entityId: medicine.id, before: recorded(medicine) }],
        };
      },
    }),
  };
}
