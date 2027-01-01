/** A doctor's templates and usual medicines. Only ever the asking doctor's own. */
import {
  MAX_TEMPLATES,
  removeTemplateInput,
  saveTemplateInput,
  type PrescribingHabits,
  type Prescription,
} from '@clinickel/contracts';
import {
  ageOn,
  AppError,
  describeLine,
  lineProblems,
  newId,
  PRESCRIPTION_PERMISSIONS as may,
  USUAL_DOSE_AGE,
  usualMedicines,
  type Actor,
} from '@clinickel/core';
import {
  insertTemplate,
  lockClinic,
  markTemplateRemoved,
  recentlyWrittenBy,
  templatesOf,
} from '@clinickel/db';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../pipeline/command.ts';

/** Enough to know a doctor's habits; older ones say little about how they write now. */
const LEARNT_FROM = 500;

function writer(actor: Actor) {
  // Nothing but a signed-in doctor is permitted to get here.
  if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
  return actor;
}

const logged = (name: string, { items, advice }: Prescription) => ({
  name,
  lines: items.map(describeLine),
  advice,
});

export const readHabits = defineQuery({
  permission: may.readPrescriptions,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const { staffId } = writer(actor);
    const past = await recentlyWrittenBy(tx, staffId, LEARNT_FROM);
    const result: PrescribingHabits = {
      templates: (await templatesOf(tx, staffId)).map(({ id, name, items, advice }) => ({
        id,
        name,
        prescription: { items, advice },
      })),
      medicines: usualMedicines(
        past.map(({ date, items, dateOfBirth }) => ({
          items,
          adult: dateOfBirth !== null && ageOn(dateOfBirth, date) >= USUAL_DOSE_AGE,
        })),
      ),
    };
    // No patient's record is shown, and none can be told from it.
    return { result, viewed: [] };
  },
});

export const saveTemplate = defineCommand({
  permission: may.writePrescriptions,
  input: saveTemplateInput,
  async run({ tx, actor, input }) {
    const { clinicId, staffId } = writer(actor);
    const { name, prescription } = input;
    const { items, advice } = prescription;
    if (items.length === 0 && !advice.trim()) {
      throw new AppError('validation_failed', 'A template needs a medicine or advice.');
    }
    if (items.some((line) => lineProblems(line).length > 0)) {
      throw new AppError('validation_failed', 'A line of the template is not complete.');
    }
    // So that two screens cannot save one name at once.
    await lockClinic(tx);
    const own = await templatesOf(tx, staffId);
    if (own.some((one) => one.name.toLowerCase() === name.toLowerCase())) {
      throw new AppError('conflict', 'You already have a template of that name.');
    }
    if (own.length >= MAX_TEMPLATES) {
      throw new AppError('validation_failed', 'You have as many templates as can be kept.');
    }
    const id = newId();
    await insertTemplate(tx, { id, clinicId, membershipId: staffId, name, items, advice });
    return {
      result: { id },
      audit: [
        { entityType: 'prescription_template', entityId: id, after: logged(name, prescription) },
      ],
    };
  },
});

export const removeTemplate = defineCommand({
  permission: may.writePrescriptions,
  input: removeTemplateInput,
  async run({ tx, actor, input }) {
    const { staffId } = writer(actor);
    await lockClinic(tx);
    const template = (await templatesOf(tx, staffId)).find((one) => one.id === input.templateId);
    if (!template) throw new AppError('not_found', 'That template was not found.');
    await markTemplateRemoved(tx, template.id, new Date());
    return {
      result: null,
      audit: [
        {
          entityType: 'prescription_template',
          entityId: template.id,
          before: logged(template.name, template),
        },
      ],
    };
  },
});
