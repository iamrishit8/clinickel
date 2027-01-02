/** Changes to patient records. Run them through `execute`. */
import {
  mergePatientsInput,
  patientInput,
  registerPatientInput,
  updatePatientInput,
  viewedOfflineInput,
  type PatientDetails,
} from '@clinickel/contracts';
import {
  AppError,
  applyEdit,
  isPlausibleDateOfBirth,
  newId,
  PATIENT_PERMISSIONS as may,
  todayInIndia,
} from '@clinickel/core';
import {
  clearMerge,
  findPatient,
  insertPatient,
  lockClinic,
  updatePatientRow,
  type TenantTx,
  currentPatients,
} from '@clinickel/db';
import { defineCommand, type AuditedRecord } from '../pipeline/command.ts';
import { detailsOf, findMatches } from './matches.ts';

/**
 * Changes to a clinic's patients happen one at a time, so that two desks cannot both register
 * one person, or merge two records into each other.
 */
export async function holdPatients(tx: TenantTx) {
  if (!(await lockClinic(tx))) throw new AppError('not_found', 'This clinic was not found.');
}

async function mustFind(tx: TenantTx, patientId: string) {
  const patient = await findPatient(tx, patientId);
  if (!patient) throw new AppError('not_found', 'That patient was not found.');
  return patient;
}

/** A record still in use. One that was merged away is read through the record it joined. */
/** The person's record in use, whichever of their records is named. */
export async function inUse(tx: TenantTx, patientId: string) {
  const [patient] = await currentPatients(tx, [patientId]);
  if (!patient) throw new AppError('not_found', 'That patient was not found.');
  return patient;
}

export async function mustBeCurrent(tx: TenantTx, patientId: string) {
  const patient = await mustFind(tx, patientId);
  if (patient.mergedIntoId) {
    throw new AppError('conflict', 'That record has been merged into another. Open it again.');
  }
  return patient;
}

function checkDateOfBirth({ dateOfBirth, dateOfBirthEstimated }: PatientDetails) {
  const wrong = dateOfBirth
    ? !isPlausibleDateOfBirth(dateOfBirth, todayInIndia(new Date()))
    : dateOfBirthEstimated;
  if (wrong) {
    throw new AppError('validation_failed', 'Check the age or date of birth.', {
      issues: [{ path: 'dateOfBirth', message: 'Check the age or date of birth.' }],
    });
  }
}

export const registerPatient = defineCommand({
  permission: may.register,
  input: registerPatientInput,
  async run({ tx, actor, input }) {
    const { notDuplicates, newPatientId, ...details } = input;
    checkDateOfBirth(details);
    await holdPatients(tx);
    const unanswered = (await findMatches(tx, [details])).filter(
      ({ patient, strength }) => strength === 'likely' && !notDuplicates.includes(patient.id),
    );
    if (unanswered.length > 0) {
      throw new AppError('conflict', 'This patient may already be registered.');
    }
    const patientId = newPatientId ?? newId();
    await insertPatient(tx, { id: patientId, clinicId: actor.clinicId, ...details });
    return {
      result: { patientId },
      audit: [{ entityType: 'patient', entityId: patientId, after: { ...details } }],
    };
  },
});

export const updatePatient = defineCommand({
  permission: may.update,
  input: updatePatientInput,
  async run({ tx, input }) {
    const { patientId, seen, ...sent } = input;
    checkDateOfBirth(sent);
    await holdPatients(tx);
    const before = detailsOf(await mustBeCurrent(tx, patientId));
    const details = applyEdit<PatientDetails>(seen, sent, before);
    if (!details) throw new AppError('conflict', 'Someone else changed this. Open it again.');
    await updatePatientRow(tx, patientId, details);
    return {
      result: null,
      audit: [{ entityType: 'patient', entityId: patientId, before, after: { ...details } }],
    };
  },
});

export const mergePatients = defineCommand({
  permission: may.merge,
  input: mergePatientsInput,
  async run({ tx, input }) {
    const { keepId, duplicateId } = input;
    if (keepId === duplicateId) {
      throw new AppError('bad_request', 'A record cannot be merged into itself.');
    }
    await holdPatients(tx);
    await mustBeCurrent(tx, keepId);
    await mustBeCurrent(tx, duplicateId);
    await updatePatientRow(tx, duplicateId, { mergedIntoId: keepId, mergedAt: new Date() });
    return {
      result: null,
      audit: [
        {
          entityType: 'patient',
          entityId: duplicateId,
          before: { mergedInto: null },
          after: { mergedInto: keepId },
        },
        { entityType: 'patient', entityId: keepId, after: { mergedRecord: duplicateId } },
      ],
    };
  },
});

export const unmergePatient = defineCommand({
  permission: may.unmerge,
  input: patientInput,
  async run({ tx, input }) {
    await holdPatients(tx);
    const { id, mergedIntoId } = await mustFind(tx, input.patientId);
    if (!mergedIntoId) throw new AppError('conflict', 'That record is not merged.');
    await clearMerge(tx, id);
    return {
      result: null,
      audit: [
        {
          entityType: 'patient',
          entityId: id,
          before: { mergedInto: mergedIntoId },
          after: { mergedInto: null },
        },
        { entityType: 'patient', entityId: mergedIntoId, before: { mergedRecord: id } },
      ],
    };
  },
});

/**
 * Puts in the activity log what a device showed from its own copy. The time is the device's word,
 * so it is recorded as a value beside the hub's own time.
 */
export const recordOfflineViews = defineCommand({
  permission: may.read,
  input: viewedOfflineInput,
  async run({ tx, input }) {
    const audit: AuditedRecord[] = [];
    for (const { patientId, at } of input.views) {
      if (!(await findPatient(tx, patientId))) continue;
      audit.push({ entityType: 'patient', entityId: patientId, after: { viewedOfflineAt: at } });
    }
    const [first, ...rest] = audit;
    if (!first) throw new AppError('not_found', 'That patient was not found.');
    return { result: null, audit: [first, ...rest] };
  },
});
