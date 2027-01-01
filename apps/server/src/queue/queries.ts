/** One branch's queue for today. */
import { queueInput, type Queue, type QueueEntry, type Wait } from '@clinickel/contracts';
import {
  consultationMinutes,
  estimateWaits,
  isAwaiting,
  lastWentAhead,
  MIN_SAMPLES,
  momentInIndia,
  paceFrom,
  QUEUE_PERMISSIONS as may,
  turnOrder,
  type Actor,
} from '@clinickel/core';
import {
  appointmentsOn,
  currentPatientsById,
  doctorQueueBetween,
  queueOn,
  viewedSince,
  type QueueRow,
  type TenantTx,
} from '@clinickel/db';
import { summaryOf } from '../patients/matches.ts';
import { defineQuery } from '../pipeline/command.ts';
import { issuesTokens } from './commands.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** How far back a doctor's pace is looked for on a day that does not yet show it. */
const PACE_DAYS = 30;

/**
 * The screen asks every few seconds. Each person is logged as having seen each patient once an
 * hour, as for records seen offline, so that the log stays readable.
 */
export async function newlyViewed(
  tx: TenantTx,
  actor: Actor,
  patientIds: string[],
  action: string = may.list.action,
) {
  const seen =
    actor.kind === 'staff'
      ? await viewedSince(tx, {
          actorId: actor.staffId,
          action,
          since: new Date(Date.now() - HOUR_MS),
        })
      : new Set<string>();
  return [...new Set(patientIds)]
    .filter((id) => !seen.has(id))
    .map((entityId) => ({ entityType: 'patient', entityId }));
}

/** Where each waiting patient stands in their doctor's order of calling. */
export function turnsOf(rows: QueueRow[]) {
  const turns = new Map<string, number>();
  for (const doctor of new Set(rows.map((row) => row.membershipId))) {
    const day = rows.filter((row) => row.membershipId === doctor);
    const waiting = day.filter((row) => isAwaiting(row.status));
    turnOrder(waiting, lastWentAhead(day)).forEach((row, index) => turns.set(row.id, index + 1));
  }
  return turns;
}

/** The minutes of a doctor's consultations on earlier days, latest first. */
async function earlierMinutes(tx: TenantTx, branchId: string, membershipId: string, date: string) {
  const since = new Date(Date.parse(date) - PACE_DAYS * DAY_MS).toISOString().slice(0, 10);
  const rows = await doctorQueueBetween(tx, { branchId, membershipId, since, before: date });
  // Day by day, so that the night between two is not taken for a hand-over.
  const days = [...new Set(rows.map((row) => row.date))];
  return days.flatMap((day) => consultationMinutes(rows.filter((row) => row.date === day)));
}

/** The wait of everyone yet to be seen, from their own doctor's pace. */
export async function waitsOf(
  tx: TenantTx,
  where: { branchId: string; date: string },
  rows: QueueRow[],
  turns: ReadonlyMap<string, number>,
) {
  const now = new Date();
  const waits = new Map<string, Wait>();
  for (const doctor of new Set(rows.map((row) => row.membershipId))) {
    const day = rows.filter((row) => row.membershipId === doctor);
    if (!day.some((row) => isAwaiting(row.status))) continue;
    const today = consultationMinutes(day);
    const earlier =
      today.length < MIN_SAMPLES
        ? await earlierMinutes(tx, where.branchId, doctor, where.date)
        : [];
    for (const [id, wait] of estimateWaits(day, turns, paceFrom(today, earlier), now)) {
      waits.set(id, wait);
    }
  }
  return waits;
}

export const readQueue = defineQuery({
  permission: may.list,
  input: queueInput,
  async run({ tx, actor, input }) {
    const { date } = momentInIndia(new Date());
    const rows = await queueOn(tx, input.branchId, date);
    const booked = await appointmentsOn(tx, input.branchId, date);
    const patients = await currentPatientsById(tx, [
      ...new Set([...rows, ...booked].map((row) => row.patientId)),
    ]);
    const patientOf = (id: string) => {
      const patient = patients.get(id);
      if (!patient) throw new Error('A queue entry has no patient');
      return summaryOf(patient);
    };
    const times = new Map(booked.map((row) => [row.id, row.time]));
    const turns = turnsOf(rows);
    const issuedHere = await issuesTokens(tx);
    // A copy that only follows the hub is a sync behind, so its times would be wrong.
    const waits = issuedHere
      ? await waitsOf(tx, { branchId: input.branchId, date }, rows, turns)
      : new Map<string, Wait>();
    const entries: QueueEntry[] = rows.map((row) => ({
      id: row.id,
      staffId: row.membershipId,
      number: row.number,
      status: row.status,
      priority: row.priority,
      priorityReason: row.priorityReason,
      turn: turns.get(row.id) ?? null,
      wait: waits.get(row.id) ?? null,
      appointmentTime: (row.appointmentId && times.get(row.appointmentId)) || null,
      checkedInAt: row.checkedInAt.toISOString(),
      patient: patientOf(row.patientId),
      repeated: rows.some(
        (one) =>
          one.id !== row.id && one.membershipId === row.membershipId && one.number === row.number,
      ),
    }));
    const expected: Queue['expected'] = booked
      .filter((row) => row.status === 'booked')
      .map((row) => ({
        id: row.id,
        branchId: row.branchId,
        staffId: row.membershipId,
        date: row.date,
        time: row.time,
        status: row.status,
        channel: row.channel,
        patient: patientOf(row.patientId),
        problem: null,
      }));
    const result: Queue = { date, issuedHere, entries, expected };
    const shownIds = [...entries, ...expected].map((one) => one.patient.id);
    return { result, viewed: await newlyViewed(tx, actor, shownIds) };
  },
});
