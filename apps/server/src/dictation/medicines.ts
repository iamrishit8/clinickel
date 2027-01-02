/**
 * Medicines said in a dictation. That the words are leaving is recorded, the reader is asked
 * outside any transaction, and what it answers is checked against the words, matched to the
 * catalogue and answered. Nothing is kept until the doctor has ticked it and adds it.
 */
import { ReaderError, type SpokenReader } from '@clinickel/adapters';
import {
  addSpokenInput,
  findSpokenInput,
  type PaperDraft,
  type SpokenMedicines,
} from '@clinickel/contracts';
import {
  AppError,
  CLINICAL_PERMISSIONS as may,
  isAllowed,
  PRESCRIPTION_PERMISSIONS,
  reviewProblem,
  tidySpoken,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, findPatient, type Database } from '@clinickel/db';
import { z } from 'zod';
import { matcherFor } from '../paper/matching.ts';
import { holdPatients } from '../patients/commands.ts';
import {
  defineCommand,
  defineQuery,
  execute,
  query,
  staffOf,
  type Request,
} from '../pipeline/command.ts';
import { addToPrescription } from '../prescribing/append.ts';
import { writtenFor } from '../prescribing/prescriptions.ts';
import type { ReferenceFor } from '../prescribing/reference.ts';
import { parseInput } from '../validate.ts';

const mayPrescribe = (actor: Actor) => {
  if (!isAllowed(actor, PRESCRIPTION_PERMISSIONS.writePrescriptions)) {
    throw new AppError('forbidden', 'You do not have permission.');
  }
};

// Invented answers never reach a clinic treating people.
export const offeredReader = (reader: SpokenReader | undefined, clinicId: string) =>
  reader?.demonstration && clinicId !== DEMO_CLINIC_ID ? undefined : reader;

const recordAsking = defineCommand({
  permission: may.dictate,
  input: findSpokenInput,
  async run({ tx, actor, input }) {
    mayPrescribe(actor);
    if (!(await findPatient(tx, input.patientId))) {
      throw new AppError('not_found', 'That patient was not found.');
    }
    return { result: null, audit: [{ entityType: 'prescription', entityId: input.patientId }] };
  },
});

const matched = (referenceFor: ReferenceFor, draft: PaperDraft) =>
  defineQuery({
    permission: may.dictate,
    input: z.strictObject({ patientId: z.uuid() }),
    async run({ tx, actor, input }) {
      const patient = await findPatient(tx, input.patientId);
      if (!patient) throw new AppError('not_found', 'That patient was not found.');
      const matcher = await matcherFor(tx, actor, referenceFor, patient);
      const result = {
        matches: matcher.match(draft),
        databaseSearched: matcher.databaseSearched,
      };
      return { result, viewed: [] };
    },
  });

export async function findSpokenMedicines(
  database: Database,
  reader: SpokenReader | undefined,
  referenceFor: ReferenceFor,
  request: Request,
): Promise<SpokenMedicines> {
  await execute(database, recordAsking, request);
  const offered = offeredReader(reader, request.actor.clinicId);
  if (!offered) throw new AppError('conflict', 'Finding medicines is not set up on this server.');
  const { patientId, text } = parseInput(findSpokenInput, request.input);
  const spoken = await offered.read(text).then(
    (reading) => tidySpoken(reading, text),
    (thrown: unknown) => {
      if (!(thrown instanceof ReaderError)) throw thrown;
      if (thrown.failure === 'unreachable') {
        throw new AppError('unavailable', 'The reading service cannot be reached.');
      }
      throw new AppError('conflict', 'The medicines could not be picked out.');
    },
  );
  const found = await query(database, matched(referenceFor, spoken.draft), {
    ...request,
    input: { patientId },
  });
  return { ...spoken, ...found, demonstration: offered.demonstration };
}

export const addSpokenMedicines = defineCommand({
  permission: may.dictate,
  input: addSpokenInput,
  async run({ tx, actor, input }) {
    mayPrescribe(actor);
    // The same rule as for a page: every part of every medicine kept is ticked.
    if (reviewProblem(input.draft, input.review)) {
      throw new AppError('validation_failed', 'Not every medicine has been checked.');
    }
    await holdPatients(tx);
    const { patient, rows } = await writtenFor(tx, input.patientId);
    const ids = {
      clinicId: actor.clinicId,
      patientId: patient.id,
      membershipId: staffOf(actor).staffId,
      date: todayInIndia(new Date()),
    };
    const lines = await addToPrescription(tx, ids, rows, input.review.medicines);
    // Where all were there already, the asking is still recorded.
    const [changed = { entityType: 'prescription', entityId: patient.id }] = lines.audit;
    return { result: { ...lines.result }, audit: [changed] };
  },
});
