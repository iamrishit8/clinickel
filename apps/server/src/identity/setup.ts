/** Opening hours, doctors' fees and the letterhead: reading them and changing them. */
import {
  setDoctorProfileInput,
  setLetterheadInput,
  setOpeningHoursInput,
  type ClinicSetup,
  type DoctorProfile,
} from '@clinickel/contracts';
import {
  AppError,
  checkOpeningHours,
  IDENTITY_PERMISSIONS as may,
  schedulesInForce,
} from '@clinickel/core';
import {
  findBranch,
  findLetterhead,
  findMembership,
  listDoctorProfiles,
  listBranches,
  listDoctorSchedules,
  listMemberships,
  listOpeningPeriods,
  lockClinic,
  replaceOpeningPeriods,
  saveDoctorProfile,
  saveLetterhead,
} from '@clinickel/db';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../pipeline/command.ts';

/** What every member of staff may see: no phone numbers. */
export const readSetup = defineQuery({
  permission: may.readClinic,
  input: z.strictObject({}),
  async run({ tx }) {
    const profiles = new Map(
      (await listDoctorProfiles(tx)).map(({ staffId, ...profile }) => [staffId, profile]),
    );
    const members = await listMemberships(tx);
    const doctors = members
      .filter((member) => member.roles.includes('doctor'))
      .map(({ id, fullName, registrationNumber, active }) => ({
        staffId: id,
        fullName,
        registrationNumber,
        active,
        profile: profiles.get(id) ?? null,
      }));
    const result: ClinicSetup = {
      hours: await listOpeningPeriods(tx),
      doctors,
      schedules: schedulesInForce(await listDoctorSchedules(tx), members, await listBranches(tx)),
      letterhead: (await findLetterhead(tx)) ?? null,
    };
    // No patient record is shown.
    return { result, viewed: [] };
  },
});

export const setOpeningHours = defineCommand({
  permission: may.setHours,
  input: setOpeningHoursInput,
  async run({ tx, actor, input: { branchId, periods } }) {
    // One change at a time, so that two saves cannot interleave their periods.
    await lockClinic(tx);
    if (!(await findBranch(tx, branchId))) {
      throw new AppError('not_found', 'That branch was not found.');
    }
    checkOpeningHours(periods);
    const describe = (list: typeof periods) =>
      list.map(({ day, opens, closes }) => `${day} ${opens}-${closes}`).sort();
    const before = (await listOpeningPeriods(tx)).filter((one) => one.branchId === branchId);
    await replaceOpeningPeriods(tx, actor.clinicId, branchId, periods);
    return {
      result: null,
      audit: [
        {
          entityType: 'opening_hours',
          entityId: branchId,
          before: { periods: describe(before) },
          after: { periods: describe(periods) },
        },
      ],
    };
  },
});

const withoutId = ({
  qualifications,
  consultationFeePaise,
  followUpFeePaise,
  followUpDays,
}: DoctorProfile) => ({ qualifications, consultationFeePaise, followUpFeePaise, followUpDays });

export const setDoctorProfile = defineCommand({
  permission: may.setDoctorProfile,
  input: setDoctorProfileInput,
  async run({ tx, actor, input }) {
    await lockClinic(tx);
    const { staffId, ...after } = input;
    const member = await findMembership(tx, staffId);
    if (!member?.roles.includes('doctor')) {
      throw new AppError('not_found', 'That doctor was not found.');
    }
    const found = (await listDoctorProfiles(tx)).find((one) => one.staffId === staffId);
    await saveDoctorProfile(tx, { ...after, clinicId: actor.clinicId, membershipId: staffId });
    return {
      result: null,
      audit: [
        {
          entityType: 'doctor_profile',
          entityId: staffId,
          ...(found ? { before: withoutId(found) } : {}),
          after,
        },
      ],
    };
  },
});

/** The log says which picture it was without keeping every copy of it. */
const forLog = ({ tagline, footer, logo }: z.output<typeof setLetterheadInput>) => ({
  tagline,
  footer,
  logo: logo && createHash('sha256').update(logo).digest('hex').slice(0, 12),
});

export const setLetterhead = defineCommand({
  permission: may.setLetterhead,
  input: setLetterheadInput,
  async run({ tx, actor, input }) {
    await lockClinic(tx);
    const before = await findLetterhead(tx);
    await saveLetterhead(tx, { ...input, clinicId: actor.clinicId });
    return {
      result: null,
      audit: [
        {
          entityType: 'letterhead',
          entityId: actor.clinicId,
          ...(before ? { before: forLog(before) } : {}),
          after: forLog(input),
        },
      ],
    };
  },
});
