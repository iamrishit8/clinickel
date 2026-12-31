/** What can be read about patients. Run them through `query`. Everything shown is recorded. */
import {
  findPatientsInput,
  patientDetailsInput,
  patientInput,
  type PatientProfile,
  type PatientSearchResult,
  type PatientSummary,
} from '@clinickel/contracts';
import { AppError, nameWords, PATIENT_PERMISSIONS as may } from '@clinickel/core';
import {
  currentPatients,
  mergedInto,
  patientGroup,
  patientsByPhone,
  searchPatients,
  type PatientSearch,
} from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';
import { findMatches, summaryOf } from './matches.ts';

export const PATIENT_SEARCH_LIMIT = 20;
/** Fewer digits than this match too many people to be looking for anyone. */
const FEWEST_DIGITS = 4;

const shown = (patients: PatientSummary[]) =>
  [...new Set(patients.map(({ id }) => id))].map((entityId) => ({
    entityType: 'patient',
    entityId,
  }));

/** A number however it was typed, or else a name. Nothing if too little was typed. */
function searchFor(text: string): PatientSearch | undefined {
  if (/^[\d\s().+-]+$/.test(text)) {
    const digits = text.replace(/\D/g, '');
    return digits.length < FEWEST_DIGITS ? undefined : { phoneDigits: digits.slice(-10) };
  }
  const words = nameWords(text).slice(0, 5);
  return words.length > 0 ? { nameWords: words } : undefined;
}

export const findPatients = defineQuery({
  permission: may.search,
  input: findPatientsInput,
  async run({ tx, input }) {
    const search = searchFor(input.search);
    const found = search
      ? await searchPatients(tx, search, PATIENT_SEARCH_LIMIT)
      : { patients: [], more: false };
    const result: PatientSearchResult = {
      patients: found.patients.map(summaryOf),
      more: found.more,
    };
    return { result, viewed: shown(result.patients) };
  },
});

/** Before registering: who is on this number, and whether this person is already recorded. */
export const findExisting = defineQuery({
  permission: may.search,
  input: patientDetailsInput,
  async run({ tx, input }) {
    const family = (await patientsByPhone(tx, [input.phone])).map(summaryOf);
    const matches = await findMatches(tx, [input]);
    const result = { family, matches };
    return { result, viewed: shown([...family, ...matches.map((match) => match.patient)]) };
  },
});

export const readPatient = defineQuery({
  permission: may.read,
  input: patientInput,
  async run({ tx, input }) {
    const [current] = await currentPatients(tx, [input.patientId]);
    if (!current) throw new AppError('not_found', 'That patient was not found.');
    const records = await patientGroup(tx, current.id);
    const family = await patientsByPhone(tx, [...new Set(records.map((record) => record.phone))]);
    const result: PatientProfile = {
      patient: summaryOf(current),
      family: family.filter((other) => other.id !== current.id).map(summaryOf),
      duplicates: await findMatches(tx, records, current.id),
      merged: (await mergedInto(tx, current.id)).map(summaryOf),
    };
    const { patient, duplicates, merged } = result;
    const all = [patient, ...result.family, ...duplicates.map((d) => d.patient), ...merged];
    return { result, viewed: shown(all) };
  },
});
