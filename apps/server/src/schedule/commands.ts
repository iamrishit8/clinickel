/** Doctors' weeks and holidays: reading holidays and changing both. */
import { addHolidayInput, cancelHolidayInput, setDoctorScheduleInput } from '@clinickel/contracts';
import {
  AppError,
  checkSchedule,
  SCHEDULE_PERMISSIONS as may,
  schedulesInForce,
  todayInIndia,
  type Session,
} from '@clinickel/core';
import {
  cancelHolidayRow,
  findBranch,
  findMembership,
  insertHoliday,
  listBranches,
  listDoctorSchedules,
  listHolidays,
  lockClinic,
  saveDoctorSchedule,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../pipeline/command.ts';

/** Past holidays no longer change any day that can be booked. */
export const readHolidays = defineQuery({
  permission: may.listHolidays,
  input: z.strictObject({}),
  async run({ tx }) {
    // No patient record is shown.
    return { result: await listHolidays(tx, todayInIndia(new Date())), viewed: [] };
  },
});

async function doctor(tx: TenantTx, staffId: string) {
  const member = await findMembership(tx, staffId);
  if (!member?.roles.includes('doctor') || !member.active) {
    throw new AppError('not_found', 'That doctor was not found.');
  }
  return member;
}

async function checkBranch(tx: TenantTx, branchId: string) {
  if (!(await findBranch(tx, branchId))) {
    throw new AppError('not_found', 'That branch was not found.');
  }
}

const describe = (sessions: readonly Session[]) =>
  sessions
    .map(
      (one) =>
        `${one.day} ${one.starts}-${one.ends}, ${one.slotMinutes} min, walk-in ${one.walkInQuota}, online ${one.onlineQuota}`,
    )
    .sort();

export const setDoctorSchedule = defineCommand({
  permission: may.setSchedule,
  input: setDoctorScheduleInput,
  async run({ tx, actor, input: { staffId, branchId, sessions } }) {
    // One change at a time, so that two saves cannot put a doctor in two places.
    await lockClinic(tx);
    const member = await doctor(tx, staffId);
    await checkBranch(tx, branchId);
    if (member.branches !== 'all' && !member.branches.includes(branchId)) {
      throw new AppError('validation_failed', 'That doctor does not work at this branch.');
    }
    const theirs = (await listDoctorSchedules(tx)).filter((one) => one.staffId === staffId);
    checkSchedule(
      sessions,
      schedulesInForce(theirs, [member], await listBranches(tx))
        .filter((one) => one.branchId !== branchId)
        .flatMap((one) => one.sessions),
    );
    const before = theirs.find((one) => one.branchId === branchId);
    await saveDoctorSchedule(tx, {
      clinicId: actor.clinicId,
      membershipId: staffId,
      branchId,
      sessions,
    });
    return {
      result: null,
      audit: [
        {
          entityType: 'doctor_schedule',
          entityId: staffId,
          ...(before ? { before: { branchId, sessions: describe(before.sessions) } } : {}),
          after: { branchId, sessions: describe(sessions) },
        },
      ],
    };
  },
});

export const addHoliday = defineCommand({
  permission: may.addHoliday,
  input: addHolidayInput,
  async run({ tx, actor, input }) {
    const { branchId, staffId, from, to, reason } = input;
    if (to < from || to < todayInIndia(new Date())) {
      const message =
        to < from ? 'The last day is before the first.' : 'Those days have already passed.';
      throw new AppError('validation_failed', message, { issues: [{ path: 'to', message }] });
    }
    if (branchId) await checkBranch(tx, branchId);
    if (staffId) await doctor(tx, staffId);
    const id = await insertHoliday(tx, {
      clinicId: actor.clinicId,
      branchId,
      membershipId: staffId,
      fromDate: from,
      toDate: to,
      reason,
    });
    return { result: { id }, audit: [{ entityType: 'holiday', entityId: id, after: input }] };
  },
});

export const cancelHoliday = defineCommand({
  permission: may.cancelHoliday,
  input: cancelHolidayInput,
  async run({ tx, input: { holidayId } }) {
    await lockClinic(tx);
    const found = await cancelHolidayRow(tx, holidayId);
    if (!found) throw new AppError('not_found', 'That holiday was not found.');
    const { id, ...before } = found;
    return { result: null, audit: [{ entityType: 'holiday', entityId: id, before }] };
  },
});
