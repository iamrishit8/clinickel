/** What the public pages read. Run them through `query`, as the system. */
import {
  visitClinicInput,
  visitSlotsInput,
  visitStatusInput,
  type VisitClinic,
  type VisitSlots,
  type VisitStatus,
  type Wait,
} from '@clinickel/contracts';
import {
  AppError,
  isAwaiting,
  momentInIndia,
  openSlots,
  publicDates,
  queueCopy,
  VISIT_PERMISSIONS as may,
} from '@clinickel/core';
import {
  appointmentsOn,
  findAppointment,
  findClinic,
  findQueueEntry,
  listBranches,
  listMemberships,
  listSyncHubs,
  queueOn,
  type TenantTx,
} from '@clinickel/db';
import { readTimetable, type Timetable } from '../appointments/book.ts';
import { defineQuery } from '../pipeline/command.ts';
import { turnsOf, waitsOf } from '../queue/queries.ts';

const notFound = () => new AppError('not_found', 'That page was not found.');

async function mustFindClinic(tx: TenantTx) {
  const clinic = await findClinic(tx);
  if (!clinic) throw notFound();
  return clinic;
}

const takesOnline = ({ schedules }: Timetable, branchId: string, staffId: string) =>
  schedules.some(
    (one) =>
      one.branchId === branchId &&
      one.staffId === staffId &&
      one.sessions.some((session) => session.onlineQuota > 0),
  );

export const readVisitClinic = defineQuery({
  permission: may.view,
  input: visitClinicInput,
  async run({ tx }) {
    const clinic = await mustFindClinic(tx);
    const timetable = await readTimetable(tx, momentInIndia(new Date()).date);
    const doctors = await listMemberships(tx);
    const branches = (await listBranches(tx))
      .filter((branch) => branch.active)
      .map(({ id, name, address, city, phone }) => ({
        id,
        name,
        address,
        city,
        phone,
        doctors: doctors
          .filter((doctor) => takesOnline(timetable, id, doctor.id))
          .map((doctor) => ({ staffId: doctor.id, name: doctor.fullName })),
      }));
    const result: VisitClinic = { name: clinic.name, branches };
    return { result, viewed: [] };
  },
});

export const readVisitSlots = defineQuery({
  permission: may.view,
  input: visitSlotsInput,
  async run({ tx, input: { branchId, staffId } }) {
    await mustFindClinic(tx);
    const now = momentInIndia(new Date());
    const { schedules, holidays } = await readTimetable(tx, now.date);
    const days: VisitSlots['days'] = [];
    for (const date of publicDates(now.date)) {
      const taken = (await appointmentsOn(tx, branchId, date)).filter(
        (one) => one.membershipId === staffId && one.status !== 'cancelled',
      );
      const day = { date, branchId, staffId };
      const { sessions } = openSlots(schedules, holidays, day, taken, now, 'online');
      const times = sessions.flatMap((session) => session.free);
      if (times.length > 0) days.push({ date, times });
    }
    const result: VisitSlots = { days };
    return { result, viewed: [] };
  },
});

/** The booking or walk-in a link names, with its token if one has been given. */
async function findVisit(tx: TenantTx, visitId: string) {
  const booking = await findAppointment(tx, visitId);
  if (booking) {
    const day = await queueOn(tx, booking.branchId, booking.date);
    const mine = day.filter((one) => one.appointmentId === booking.id);
    // One marked as left may have come back and been given another.
    return { booking, entry: mine.findLast((one) => one.status !== 'left') ?? mine.at(-1), day };
  }
  const entry = await findQueueEntry(tx, visitId);
  if (!entry) throw notFound();
  return { booking: undefined, entry, day: await queueOn(tx, entry.branchId, entry.date) };
}

export const readVisit = defineQuery({
  permission: may.view,
  input: visitStatusInput,
  async run({ tx, input: { visitId } }) {
    const clinic = await mustFindClinic(tx);
    const { booking, entry, day } = await findVisit(tx, visitId);
    const of = entry ?? booking;
    if (!of) throw notFound();
    const now = new Date();
    const today = momentInIndia(now).date;
    const branch = (await listBranches(tx)).find((one) => one.id === of.branchId);
    const doctor = (await listMemberships(tx)).find((one) => one.id === of.membershipId);
    const { behind, asOf } = queueCopy(await listSyncHubs(tx), now);

    const state: VisitStatus['state'] =
      of.date < today
        ? 'past'
        : entry
          ? 'token'
          : booking?.status === 'cancelled'
            ? 'cancelled'
            : booking?.status === 'no_show'
              ? 'missed'
              : 'booked';

    let token: VisitStatus['token'] = null;
    if (entry && state === 'token') {
      const theirs = day.filter((one) => one.membershipId === entry.membershipId);
      const turns = turnsOf(theirs);
      const turn = turns.get(entry.id);
      let wait: Wait | null = null;
      // A copy that is behind would give times that are wrong.
      if (!behind && entry.date === today && isAwaiting(entry.status)) {
        const where = { branchId: entry.branchId, date: today };
        wait = (await waitsOf(tx, where, theirs, turns)).get(entry.id) ?? null;
      }
      token = {
        number: entry.number,
        status: entry.status,
        ahead: turn === undefined ? null : turn - 1,
        nowSeeing: theirs.find((one) => one.status === 'consulting')?.number ?? null,
        wait,
      };
    }
    const result: VisitStatus = {
      clinicName: clinic.name,
      branch: { id: of.branchId, name: branch?.name ?? '', phone: branch?.phone ?? '' },
      doctor: doctor?.fullName ?? '',
      date: of.date,
      time: booking?.time ?? null,
      state,
      token,
      behind,
      asOf: asOf?.toISOString() ?? null,
    };
    return { result, viewed: [] };
  },
});
