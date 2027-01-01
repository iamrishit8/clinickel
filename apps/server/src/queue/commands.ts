/** Giving tokens and moving people through the day. Run them through `execute`. */
import { checkInInput, moveTokenInput, prioritiseInput } from '@clinickel/contracts';
import {
  AppError,
  checkMove,
  goesAhead,
  isAwaiting,
  holidayOn,
  isOpen,
  MAX_TOKEN,
  momentInIndia,
  newId,
  nextToken,
  priorityOnArrival,
  QUEUE_PERMISSIONS as may,
  timesAfter,
} from '@clinickel/core';
import {
  appointmentsOfPatients,
  currentPatients,
  findAppointment,
  findQueueEntry,
  insertQueueEntry,
  listBranches,
  listHolidays,
  listMemberships,
  listSyncHubs,
  patientGroup,
  queueOn,
  updateAppointment,
  updateQueueEntry,
  type AppointmentRow,
  type QueueRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients, mustBeCurrent } from '../patients/commands.ts';
import { defineCommand, type AuditedRecord, type Json } from '../pipeline/command.ts';

/**
 * Only one server may number tokens, or two would give the same one. A database that has hubs
 * registered is the cloud's, and leaves it to them; a hub's own has none.
 */
export const issuesTokens = async (tx: TenantTx) => (await listSyncHubs(tx)).length === 0;

async function hold(tx: TenantTx) {
  if (!(await issuesTokens(tx))) {
    throw new AppError('forbidden', 'Tokens are given on the clinic’s hub.');
  }
  // One at a time, so that two desks cannot give the same number.
  await holdPatients(tx);
}

export async function checkDoctorHere(
  tx: TenantTx,
  branchId: string,
  staffId: string,
  date: string,
) {
  const branch = (await listBranches(tx)).find((one) => one.id === branchId);
  const doctor = (await listMemberships(tx)).find((one) => one.id === staffId);
  const sits =
    branch?.active &&
    doctor?.active &&
    doctor.roles.includes('doctor') &&
    (doctor.branches === 'all' || doctor.branches.includes(branchId));
  if (!sits) throw new AppError('not_found', 'That doctor does not see patients there.');
  const away = holidayOn(await listHolidays(tx, date), date, branchId, staffId);
  if (away) throw new AppError('conflict', 'The doctor is away today.');
}

/** The person as they are now, and every record of theirs, merged ones included. */
async function recordsOf(tx: TenantTx, patientId: string) {
  const [person] = await currentPatients(tx, [patientId]);
  const group = person ? await patientGroup(tx, person.id) : [];
  return { person, records: group.map((record) => record.id) };
}

async function checkNotWaiting(tx: TenantTx, records: string[], day: QueueRow[], staffId: string) {
  const waiting = day.some(
    (one) => one.membershipId === staffId && isOpen(one.status) && records.includes(one.patientId),
  );
  if (waiting) {
    throw new AppError('conflict', 'This patient already has a token for the doctor.');
  }
}

/** Moves the booking between expected and arrived, and records it. */
async function setArrived(
  tx: TenantTx,
  booking: AppointmentRow | undefined,
  arrived: boolean,
): Promise<AuditedRecord[]> {
  const from = arrived ? ['booked', 'no_show'] : ['attended'];
  if (!booking || !from.includes(booking.status)) return [];
  const status = arrived ? ('attended' as const) : ('booked' as const);
  await updateAppointment(tx, booking.id, { status });
  return [
    {
      entityType: 'appointment',
      entityId: booking.id,
      before: { status: booking.status },
      after: { patientId: booking.patientId, status },
    },
  ];
}

const describe = (row: {
  patientId: string;
  branchId: string;
  membershipId: string;
  date: string;
  number: number;
  status: string;
  priority: string;
  priorityReason: string | null;
}): Record<string, Json> => ({
  patientId: row.patientId,
  branchId: row.branchId,
  staffId: row.membershipId,
  date: row.date,
  number: row.number,
  status: row.status,
  priority: row.priority,
  priorityReason: row.priorityReason,
});

/** Gives a token to someone who has arrived, and marks today's booking with that doctor. */
export const checkIn = defineCommand({
  permission: may.checkIn,
  input: checkInInput,
  async run({ tx, actor, input }) {
    const { patientId, branchId, staffId, date, lastNumber } = input;
    await hold(tx);
    const today = momentInIndia(new Date()).date;
    if (date !== today) {
      throw new AppError('validation_failed', 'A token is only given on the day of arrival.');
    }
    await mustBeCurrent(tx, patientId);
    await checkDoctorHere(tx, branchId, staffId, date);
    const { person, records } = await recordsOf(tx, patientId);
    const day = await queueOn(tx, branchId, date);
    await checkNotWaiting(tx, records, day, staffId);
    const series = day.filter((one) => one.membershipId === staffId);
    const number = nextToken(
      series.map((one) => one.number),
      lastNumber,
    );
    if (number > MAX_TOKEN) {
      throw new AppError('conflict', 'No more tokens can be given today.');
    }
    const booking = (await appointmentsOfPatients(tx, records, date)).find(
      (one) =>
        one.date === date &&
        one.branchId === branchId &&
        one.membershipId === staffId &&
        (one.status === 'booked' || one.status === 'no_show'),
    );
    const entry = {
      id: newId(),
      clinicId: actor.clinicId,
      patientId,
      branchId,
      membershipId: staffId,
      date,
      number,
      appointmentId: booking?.id ?? null,
      priority: priorityOnArrival(person?.dateOfBirth ?? null, date),
    };
    await insertQueueEntry(tx, entry);
    const marked = await setArrived(tx, booking, true);
    return {
      result: { entryId: entry.id, number },
      audit: [
        {
          entityType: 'queue_entry',
          entityId: entry.id,
          after: describe({ ...entry, status: 'waiting', priorityReason: null }),
        },
        ...marked,
      ],
    };
  },
});

export const moveToken = defineCommand({
  permission: may.move,
  input: moveTokenInput,
  async run({ tx, input }) {
    const { entryId, from, to } = input;
    await hold(tx);
    const found = await findQueueEntry(tx, entryId);
    if (!found) throw new AppError('not_found', 'That token was not found.');
    if (found.status !== from) {
      throw new AppError('conflict', 'This token has moved on. Look again.');
    }
    checkMove(from, to);
    const day = await queueOn(tx, found.branchId, found.date);
    const others = day.filter((one) => one.id !== found.id);
    if (
      to === 'consulting' &&
      others.some((one) => one.membershipId === found.membershipId && one.status === 'consulting')
    ) {
      throw new AppError('conflict', 'Another patient is with the doctor. Finish that one first.');
    }
    // Opening a closed token again must not give one person two places.
    if (!isOpen(from) && isOpen(to)) {
      const { records } = await recordsOf(tx, found.patientId);
      await checkNotWaiting(tx, records, others, found.membershipId);
    }
    // Reopening a consultation is not a new call.
    const called = to === 'consulting' && from !== 'done';
    const waiting = others.filter(
      (one) => one.membershipId === found.membershipId && isAwaiting(one.status),
    );
    const changes = {
      status: to,
      ...timesAfter(from, to, new Date(), found),
      ...(called && { wentAhead: goesAhead(found, waiting) }),
    };
    await updateQueueEntry(tx, found.id, changes);
    const booking =
      found.appointmentId && (to === 'left' || from === 'left')
        ? await findAppointment(tx, found.appointmentId)
        : undefined;
    const marked = await setArrived(tx, booking, from === 'left');
    return {
      result: null,
      audit: [
        {
          entityType: 'queue_entry',
          entityId: found.id,
          before: describe(found),
          after: describe({ ...found, status: to }),
        },
        ...marked,
      ],
    };
  },
});

/** Marks an emergency or an elderly patient, or takes the mark away, and records why. */
export const prioritise = defineCommand({
  permission: may.prioritise,
  input: prioritiseInput,
  async run({ tx, input }) {
    const { entryId, from, to, reason } = input;
    await hold(tx);
    const found = await findQueueEntry(tx, entryId);
    if (!found) throw new AppError('not_found', 'That token was not found.');
    if (found.priority !== from || !isAwaiting(found.status)) {
      throw new AppError('conflict', 'This token has moved on. Look again.');
    }
    if (from === to) {
      throw new AppError('validation_failed', 'The token already has that priority.');
    }
    const changes = { priority: to, priorityReason: reason };
    await updateQueueEntry(tx, found.id, changes);
    return {
      result: null,
      audit: [
        {
          entityType: 'queue_entry',
          entityId: found.id,
          before: describe(found),
          after: describe({ ...found, ...changes }),
        },
      ],
    };
  },
});
