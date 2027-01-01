/** Booking from the public page. Run it through `execute`, as the system, once the number is proved. */
import { visitBookInput } from '@clinickel/contracts';
import {
  ageGroup,
  AppError,
  dateOfBirthFromAge,
  momentInIndia,
  newId,
  NOTICE_VERSION,
  ONLINE_BOOKINGS_PER_PHONE,
  refusesDecider,
  VISIT_PERMISSIONS as may,
} from '@clinickel/core';
import {
  appointmentsOfPatients,
  duplicateCandidates,
  findClinic,
  insertAppointment,
  insertConsentEvent,
  insertPatient,
  type TenantTx,
} from '@clinickel/db';
import type { z } from 'zod';
import { checkRoom } from '../appointments/book.ts';
import { consentOf } from '../consent/standing.ts';
import { findMatches } from '../patients/matches.ts';
import { holdPatients, mustBeCurrent } from '../patients/commands.ts';
import { defineCommand, type AuditedRecord } from '../pipeline/command.ts';

type Booking = z.output<typeof visitBookInput>;

async function checkNotTooMany(tx: TenantTx, phone: string, today: string) {
  const family = await duplicateCandidates(tx, { phones: [phone], datesOfBirth: [] });
  if (family.length === 0) return;
  const ids = family.flatMap(({ records }) => records.map((record) => record.id));
  const waiting = (await appointmentsOfPatients(tx, ids, today)).filter(
    (one) => one.status === 'booked' && one.channel === 'online',
  );
  if (waiting.length >= ONLINE_BOOKINGS_PER_PHONE) {
    throw new AppError('conflict', 'This number has the most bookings allowed. Call the clinic.');
  }
}

/** The agreement just ticked, with who gave it. */
async function recordAgreement(
  tx: TenantTx,
  clinicId: string,
  patientId: string,
  input: Booking,
): Promise<AuditedRecord> {
  const consent = {
    purpose: 'care' as const,
    decision: 'given' as const,
    language: input.noticeLanguage,
    method: 'online' as const,
    noticeLanguage: input.noticeLanguage,
    noticeVersion: input.noticeVersion,
    guardianName: input.guardian?.name ?? null,
    guardianRelation: input.guardian?.relation ?? null,
  };
  await insertConsentEvent(tx, { ...consent, id: newId(), clinicId, patientId, answers: [] });
  const { language, method, ...recorded } = consent;
  return {
    entityType: 'consent',
    entityId: patientId,
    after: { ...recorded, toldIn: language, agreedHow: method },
  };
}

/**
 * The record of this person under this number, or a new one. Which of the two it was is never
 * said: a number must not reveal who is registered under it.
 */
async function patientOf(tx: TenantTx, clinicId: string, input: Booking, today: string) {
  const details = {
    fullName: input.fullName,
    phone: input.phone,
    sex: input.sex,
    dateOfBirth: dateOfBirthFromAge(input.age, today),
    dateOfBirthEstimated: true,
    preferredLanguage: input.language,
  };
  const relation = input.guardian?.relation ?? null;
  const known = (await findMatches(tx, [details])).find((match) => match.strength === 'likely');
  if (known) {
    const patientId = known.patient.id;
    const audit: AuditedRecord[] = [];
    // Only where nothing is on record: a withdrawal is undone at the desk, not by a form.
    const { age, purposes } = await consentOf(tx, await mustBeCurrent(tx, patientId), new Date());
    const care = purposes.find((one) => one.purpose === 'care')?.state;
    if (care === 'not_recorded' && !refusesDecider(age, 'given', relation)) {
      audit.push(await recordAgreement(tx, clinicId, patientId, input));
    }
    return { patientId, audit };
  }
  if (refusesDecider(ageGroup(details.dateOfBirth, today), 'given', relation)) {
    throw new AppError(
      'validation_failed',
      'For a child under 18 a parent or guardian must agree; an adult agrees for themselves.',
    );
  }
  const patientId = newId();
  await insertPatient(tx, { id: patientId, clinicId, ...details });
  const audit: AuditedRecord[] = [
    { entityType: 'patient', entityId: patientId, after: { ...details } },
    await recordAgreement(tx, clinicId, patientId, input),
  ];
  return { patientId, audit };
}

export const bookOnline = defineCommand({
  permission: may.book,
  input: visitBookInput,
  async run({ tx, actor, input }) {
    const { branchId, staffId, date, time } = input;
    if (!(await findClinic(tx))) throw new AppError('not_found', 'That page was not found.');
    if (input.noticeVersion !== NOTICE_VERSION) {
      throw new AppError('conflict', 'The consent wording has changed. Reload and read it again.');
    }
    const now = momentInIndia(new Date());
    await holdPatients(tx);
    await checkNotTooMany(tx, input.phone, now.date);
    const { patientId, audit } = await patientOf(tx, actor.clinicId, input, now.date);
    const wanted = { patientId, branchId, staffId, date, time, by: 'online' as const };
    await checkRoom(tx, wanted, now);
    const id = newId();
    const row = { patientId, branchId, date, time, channel: 'online' as const };
    await insertAppointment(tx, { id, clinicId: actor.clinicId, membershipId: staffId, ...row });
    return {
      result: { appointmentId: id },
      audit: [
        { entityType: 'appointment', entityId: id, after: { ...row, staffId, status: 'booked' } },
        ...audit,
      ],
    };
  },
});
