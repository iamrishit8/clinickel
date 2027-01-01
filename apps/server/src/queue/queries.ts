/** One branch's queue for today. */
import { queueInput, type Queue, type QueueEntry } from '@clinickel/contracts';
import {
  isAwaiting,
  lastWentAhead,
  momentInIndia,
  QUEUE_PERMISSIONS as may,
  turnOrder,
  type Actor,
} from '@clinickel/core';
import {
  appointmentsOn,
  currentPatientsById,
  queueOn,
  viewedSince,
  type QueueRow,
  type TenantTx,
} from '@clinickel/db';
import { summaryOf } from '../patients/matches.ts';
import { defineQuery } from '../pipeline/command.ts';
import { issuesTokens } from './commands.ts';

const HOUR_MS = 3_600_000;

/**
 * The screen asks every few seconds. Each person is logged as having seen each patient once an
 * hour, as for records seen offline, so that the log stays readable.
 */
async function newlyViewed(tx: TenantTx, actor: Actor, patientIds: string[]) {
  const seen =
    actor.kind === 'staff'
      ? await viewedSince(tx, {
          actorId: actor.staffId,
          action: may.list.action,
          since: new Date(Date.now() - HOUR_MS),
        })
      : new Set<string>();
  return [...new Set(patientIds)]
    .filter((id) => !seen.has(id))
    .map((entityId) => ({ entityType: 'patient', entityId }));
}

/** Where each waiting patient stands in their doctor's order of calling. */
function turnsOf(rows: QueueRow[]) {
  const turns = new Map<string, number>();
  for (const doctor of new Set(rows.map((row) => row.membershipId))) {
    const day = rows.filter((row) => row.membershipId === doctor);
    const waiting = day.filter((row) => isAwaiting(row.status));
    turnOrder(waiting, lastWentAhead(day)).forEach((row, index) => turns.set(row.id, index + 1));
  }
  return turns;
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
    const entries: QueueEntry[] = rows.map((row) => ({
      id: row.id,
      staffId: row.membershipId,
      number: row.number,
      status: row.status,
      priority: row.priority,
      priorityReason: row.priorityReason,
      turn: turns.get(row.id) ?? null,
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
    const result: Queue = { date, issuedHere: await issuesTokens(tx), entries, expected };
    const shownIds = [...entries, ...expected].map((one) => one.patient.id);
    return { result, viewed: await newlyViewed(tx, actor, shownIds) };
  },
});
