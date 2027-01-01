/**
 * Waiting-room screens: turning them on and off, and what one may read. A screen holds a secret of
 * its own rather than anyone's sign-in, so a display left in a public room can do nothing else.
 */
import {
  addScreenInput,
  removeScreenInput,
  screenBoardInput,
  screensInput,
  type Board,
  type BoardCall,
  type BoardToken,
  type WaitingScreen,
} from '@clinickel/contracts';
import {
  AppError,
  isAwaiting,
  isOpen,
  momentInIndia,
  SCREEN_PERMISSIONS as may,
  screenName,
} from '@clinickel/core';
import {
  currentPatientsById,
  findClinic,
  findScreen,
  insertScreen,
  listBranches,
  listMemberships,
  queueOn,
  revokeScreen,
  screensAt,
  type QueueRow,
  type ScreenRow,
  type TenantTx,
} from '@clinickel/db';
import { sameText, sha256 } from '../auth/secrets.ts';
import { defineCommand, defineQuery } from '../pipeline/command.ts';
import { issuesTokens } from './commands.ts';
import { turnsOf, waitsOf } from './queries.ts';

/** How many of those waiting for one doctor are listed. */
const LISTED = 4;

/** A screen reads the queue where tokens are given; a copy elsewhere is behind. */
async function mustIssueHere(tx: TenantTx) {
  if (!(await issuesTokens(tx))) {
    throw new AppError('forbidden', 'A waiting-room screen is connected to the clinic’s hub.');
  }
}

const described = (row: ScreenRow) => ({
  id: row.id,
  languages: row.languages,
  showNames: row.showNames,
  createdAt: row.createdAt.toISOString(),
});

export const readScreens = defineQuery({
  permission: may.list,
  input: screensInput,
  async run({ tx, input }) {
    const result: WaitingScreen[] = (await screensAt(tx, input.branchId)).map(described);
    return { result, viewed: [] };
  },
});

export const addScreen = defineCommand({
  permission: may.add,
  input: addScreenInput,
  async run({ tx, actor, input }) {
    await mustIssueHere(tx);
    const branch = (await listBranches(tx)).find((one) => one.id === input.branchId);
    if (!branch?.active) throw new AppError('not_found', 'That branch was not found.');
    const row = await insertScreen(tx, { clinicId: actor.clinicId, ...input });
    const { branchId, languages, showNames } = input;
    return {
      result: { screenId: row.id, clinicId: actor.clinicId },
      // Without the hash: the log says a screen was added, not how it proves itself.
      audit: [
        {
          entityType: 'waiting_screen',
          entityId: row.id,
          after: { branchId, languages, showNames },
        },
      ],
    };
  },
});

export const removeScreen = defineCommand({
  permission: may.remove,
  input: removeScreenInput,
  async run({ tx, input: { screenId } }) {
    const screen = await findScreen(tx, screenId);
    if (!screen) throw new AppError('not_found', 'That screen was not found.');
    if (!screen.revokedAt) await revokeScreen(tx, screenId);
    return {
      result: { screenId },
      audit: [{ entityType: 'waiting_screen', entityId: screenId, after: { revoked: true } }],
    };
  },
});

export const readBoard = defineQuery({
  permission: may.view,
  input: screenBoardInput,
  async run({ tx, input }) {
    const screen = await findScreen(tx, input.screenId);
    // One answer whether it never was, was turned off, or the secret is wrong.
    if (!screen || screen.revokedAt || !sameText(sha256(input.secret), screen.secretHash)) {
      throw new AppError('not_found', 'This screen is not connected.');
    }
    await mustIssueHere(tx);
    const clinic = await findClinic(tx);
    const branch = (await listBranches(tx)).find((one) => one.id === screen.branchId);
    if (!clinic || !branch) throw new Error('A screen has no clinic or branch');

    const now = new Date();
    const { date } = momentInIndia(now);
    const rows = await queueOn(tx, screen.branchId, date);
    const open = rows.filter((row) => isOpen(row.status));
    const patients = screen.showNames
      ? await currentPatientsById(tx, [...new Set(open.map((row) => row.patientId))])
      : undefined;
    const token = (row: QueueRow): BoardToken => {
      const patient = patients?.get(row.patientId);
      return { number: row.number, name: patient ? screenName(patient.fullName) : null };
    };
    const turns = turnsOf(rows);
    const waits = await waitsOf(tx, { branchId: screen.branchId, date }, rows, turns);
    const staff = await listMemberships(tx);
    const nameOf = (id: string) => staff.find((one) => one.id === id)?.fullName ?? '';

    const doctors = [...new Set(open.map((row) => row.membershipId))]
      .map((staffId) => {
        const theirs = open.filter((row) => row.membershipId === staffId);
        const next = theirs
          .filter((row) => isAwaiting(row.status))
          .sort((a, b) => (turns.get(a.id) ?? 0) - (turns.get(b.id) ?? 0));
        // Those at vitals are listed as such, though they keep their place in the order.
        const listed = next.filter((row) => row.status !== 'vitals');
        return {
          staffId,
          name: nameOf(staffId),
          withDoctor: theirs.filter((row) => row.status === 'consulting').map(token),
          atVitals: theirs.filter((row) => row.status === 'vitals').map(token),
          next: listed
            .slice(0, LISTED)
            .map((row) => ({ ...token(row), wait: waits.get(row.id) ?? null })),
          more: Math.max(0, listed.length - LISTED),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const calls = open.flatMap((row): BoardCall[] => {
      const call =
        row.status === 'consulting'
          ? { to: 'doctor' as const, at: row.consultingAt }
          : row.status === 'vitals'
            ? { to: 'vitals' as const, at: row.vitalsAt }
            : undefined;
      if (!call?.at) return [];
      const at = call.at.toISOString();
      return [
        {
          ...token(row),
          id: `${row.id}:${call.to}:${at}`,
          to: call.to,
          staffId: row.membershipId,
          doctorName: nameOf(row.membershipId),
          at,
        },
      ];
    });
    calls.sort((a, b) => a.at.localeCompare(b.at));

    const result: Board = {
      clinicName: clinic.name,
      branchName: branch.name,
      date,
      now: now.toISOString(),
      languages: screen.languages,
      doctors,
      calls,
    };
    // Asked every few seconds by a display, not a person: what it shows is what the room is told,
    // so it is not logged as anyone seeing a record (D068).
    return { result, viewed: [] };
  },
});
