/**
 * Daily cash matching: the opening cash, what the ledgers say the drawer should hold, what was
 * counted, and why they differ. Nothing is stored as a balance; openings and counts are only added.
 */
import {
  cashOnInput,
  countCashInput,
  openCashInput,
  type CashCount,
  type CashDay,
  type CashDrawer,
} from '@clinickel/contracts';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  cashMovement,
  changedSinceCount,
  expectedCash,
  needsCashReason,
  todayInIndia,
} from '@clinickel/core';
import {
  addCashCount,
  addCashOpening,
  cashCountsOn,
  cashOpeningsOn,
  expensePaymentsMoved,
  expensePaymentsOn,
  findMembership,
  listBranches,
  lastCashOpening,
  listMemberships,
  moneyMoved,
  paymentsOn,
  refundsOn,
  standingCashCounts,
  type CashCountRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand, defineQuery, staffOf } from '../pipeline/command.ts';
import { branchOfStaff } from './commands.ts';
import { withState } from './standing.ts';

const EARLIER_DAYS = 14;

/** What the ledgers say moved through one branch's drawer on a day. */
async function movedOn(tx: TenantTx, branchId: string, date: string) {
  const paid = (await paymentsOn(tx, date)).filter((row) => row.branchId === branchId);
  const returned = (await refundsOn(tx, date)).filter((row) => row.branchId === branchId);
  const out = (await expensePaymentsOn(tx, date)).filter((row) => row.branchId === branchId);
  return cashMovement(await withState(tx, paid), returned, out);
}

/**
 * What the drawer should hold at the start of `today`: the last count and the cash moved after it,
 * or, where a later day was opened and never counted, that opening and the cash moved since.
 */
async function carried(tx: TenantTx, branchId: string, today: string) {
  const [count] = await standingCashCounts(tx, branchId, today, 1);
  const opening = await lastCashOpening(tx, branchId, today);
  const uncounted = opening && (!count || opening.date > count.date) ? opening : undefined;
  const from = uncounted ? { date: uncounted.date } : count && { after: count.countedAt };
  const basePaise = uncounted ? uncounted.openingPaise : count?.countedPaise;
  if (!from || basePaise === undefined) return null;
  const moved = await moneyMoved(tx, branchId, from, today);
  const out = await expensePaymentsMoved(tx, branchId, from, today);
  return expectedCash(
    basePaise,
    cashMovement(await withState(tx, moved.payments), moved.refunds, out),
  );
}

const openingOf = async (tx: TenantTx, branchId: string, date: string) =>
  (await cashOpeningsOn(tx, date)).find((row) => row.branchId === branchId);

/** What the drawer holds now by the ledgers; null where nothing says what it started with. */
export async function drawerHolds(tx: TenantTx, branchId: string, today: string) {
  const opening = await openingOf(tx, branchId, today);
  const base = opening ? opening.openingPaise : await carried(tx, branchId, today);
  return base === null ? null : expectedCash(base, await movedOn(tx, branchId, today));
}

const shownCount = (row: CashCountRow, names: Map<string, string>): CashCount => {
  const expectedPaise = expectedCash(row.openingPaise, row);
  return {
    id: row.id,
    branchId: row.branchId,
    date: row.date,
    openingPaise: row.openingPaise,
    receivedPaise: row.receivedPaise,
    returnedPaise: row.returnedPaise,
    paidOutPaise: row.paidOutPaise,
    expectedPaise,
    countedPaise: row.countedPaise,
    differencePaise: row.countedPaise - expectedPaise,
    reason: row.reason,
    countedBy: names.get(row.membershipId) ?? null,
    countedAt: row.countedAt.toISOString(),
  };
};

export const readCash = defineQuery({
  permission: may.readCash,
  input: cashOnInput,
  async run({ tx, actor, input }) {
    const today = todayInIndia(new Date());
    const date = input.date ?? today;
    const member = await findMembership(tx, staffOf(actor).staffId);
    const branches = (await listBranches(tx)).filter(
      (one) =>
        one.active && (!member || member.branches === 'all' || member.branches.includes(one.id)),
    );
    const names = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const counts = await cashCountsOn(tx, date);
    const out = (await expensePaymentsOn(tx, date)).filter((row) => row.method === 'cash');
    const drawers: CashDrawer[] = [];
    const earlier: CashCount[] = [];
    for (const { id: branchId, name } of branches) {
      const opening = await openingOf(tx, branchId, date);
      const moved = await movedOn(tx, branchId, date);
      const own = counts.filter((row) => row.branchId === branchId);
      const [standing] = own;
      drawers.push({
        branchId,
        name,
        opening: opening
          ? {
              openingPaise: opening.openingPaise,
              carriedPaise: opening.carriedPaise,
              reason: opening.reason,
              recordedBy: names.get(opening.membershipId) ?? null,
              recordedAt: opening.recordedAt.toISOString(),
            }
          : null,
        carriedPaise: await carried(tx, branchId, date),
        ...moved,
        paidOut: out
          .filter((row) => row.branchId === branchId)
          .map((row) => ({
            id: row.id,
            description: row.description,
            amountPaise: row.amountPaise,
            paidBy: names.get(row.membershipId) ?? null,
          })),
        expectedPaise: opening ? expectedCash(opening.openingPaise, moved) : null,
        counts: own.map((row) => shownCount(row, names)),
        changedSinceCount:
          standing !== undefined &&
          changedSinceCount(standing, { openingPaise: opening?.openingPaise ?? 0, ...moved }),
      });
      for (const row of await standingCashCounts(tx, branchId, today, EARLIER_DAYS)) {
        earlier.push(shownCount(row, names));
      }
    }
    earlier.sort((a, b) => b.date.localeCompare(a.date));
    const result: CashDay = { today, date, drawers, earlier };
    // No patient is named, so nobody's record is looked at.
    return { result, viewed: [] };
  },
});

export const openCash = defineCommand({
  permission: may.countCash,
  input: openCashInput,
  async run({ tx, actor, input: { branchId, openingPaise, reason } }) {
    const { staffId } = staffOf(actor);
    await holdPatients(tx);
    await branchOfStaff(tx, staffId, branchId);
    const now = new Date();
    const date = todayInIndia(now);
    const carriedPaise = await carried(tx, branchId, date);
    const differs = needsCashReason(carriedPaise, openingPaise);
    if (differs && !reason) {
      throw new AppError('validation_failed', 'Say why this is not what the last count left.');
    }
    const before = await openingOf(tx, branchId, date);
    await addCashOpening(tx, {
      clinicId: actor.clinicId,
      branchId,
      membershipId: staffId,
      date,
      openingPaise,
      carriedPaise,
      reason: differs ? reason : null,
      recordedAt: now,
    });
    return {
      result: { branchId },
      audit: [
        {
          entityType: 'cash_drawer',
          entityId: branchId,
          ...(before && { before: { date, openingPaise: before.openingPaise } }),
          after: { date, openingPaise, carriedPaise, ...(differs && reason && { reason }) },
        },
      ],
    };
  },
});

export const countCash = defineCommand({
  permission: may.countCash,
  input: countCashInput,
  async run({ tx, actor, input: { branchId, countedPaise, expectedPaise, reason } }) {
    const { staffId } = staffOf(actor);
    // Held, so that no money is taken between adding up and recording.
    await holdPatients(tx);
    await branchOfStaff(tx, staffId, branchId);
    const now = new Date();
    const date = todayInIndia(now);
    const opening = await openingOf(tx, branchId, date);
    if (!opening) throw new AppError('conflict', 'Record the opening cash first.');
    const moved = await movedOn(tx, branchId, date);
    const { openingPaise } = opening;
    if (expectedCash(openingPaise, moved) !== expectedPaise) {
      throw new AppError('conflict', 'Cash has moved since you looked. Check the amounts again.');
    }
    const differs = needsCashReason(expectedPaise, countedPaise);
    if (differs && !reason) {
      throw new AppError('validation_failed', 'Say why the cash differs.');
    }
    await addCashCount(tx, {
      clinicId: actor.clinicId,
      branchId,
      membershipId: staffId,
      date,
      openingPaise,
      ...moved,
      countedPaise,
      reason: differs ? reason : null,
      countedAt: now,
    });
    return {
      result: { branchId },
      audit: [
        {
          entityType: 'cash_drawer',
          entityId: branchId,
          after: { date, expectedPaise, countedPaise, ...(differs && reason && { reason }) },
        },
      ],
    };
  },
});
