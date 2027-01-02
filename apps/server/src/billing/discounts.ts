/**
 * Discounts over a role's limit: the desk asks, the owner answers from their phone, and the bill is
 * issued on that approval. Requests and answers are only ever added.
 */
import {
  askDiscountInput,
  decideDiscountInput,
  issueApprovedBillInput,
  setDiscountLimitInput,
  type DiscountRequest,
  type DiscountRequests,
  type DiscountsWaiting,
} from '@clinickel/contracts';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  discountLimit,
  discountState,
  mostDiscount,
  todayInIndia,
  type IssuingPoint,
} from '@clinickel/core';
import {
  addDiscountDecision,
  addDiscountRequest,
  billsOfDiscountRequests,
  currentPatientsById,
  discountDecisionsFor,
  discountRequestById,
  discountRequestsOn,
  findMembership,
  listDiscountLimits,
  listMemberships,
  setDiscountLimitRow,
  type DiscountRequestRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { holdPatients, inUse } from '../patients/commands.ts';
import { defineCommand, defineQuery, staffOf } from '../pipeline/command.ts';
import { branchOfStaff, priced, writeBill } from './commands.ts';

export const setDiscountLimit = defineCommand({
  permission: may.setDiscountLimit,
  input: setDiscountLimitInput,
  async run({ tx, actor, input: { role, maxPercent } }) {
    await holdPatients(tx);
    const before = (await listDiscountLimits(tx)).find((one) => one.role === role);
    await setDiscountLimitRow(tx, { clinicId: actor.clinicId, role, maxPercent });
    return {
      result: { role, maxPercent },
      audit: [
        {
          entityType: 'discount_limit',
          entityId: actor.clinicId,
          before: { role, maxPercent: before?.maxPercent ?? 0 },
          after: { role, maxPercent },
        },
      ],
    };
  },
});

export const askDiscount = defineCommand({
  permission: may.askDiscount,
  input: askDiscountInput,
  async run({ tx, actor, input: { patientId, branchId, lines, discount } }) {
    const { staffId, roles } = staffOf(actor);
    await holdPatients(tx);
    const patient = await inUse(tx, patientId);
    const branch = await branchOfStaff(tx, staffId, branchId);
    const { charges, grossPaise } = await priced(tx, lines, discount.paise);
    const percent = discountLimit(roles, await listDiscountLimits(tx));
    if (discount.paise <= mostDiscount(grossPaise, percent)) {
      throw new AppError('conflict', 'That discount needs no approval.');
    }
    const now = new Date();
    const items = charges.map((one) => `${one.quantity} × ${one.description}`);
    const requestId = await addDiscountRequest(tx, {
      clinicId: actor.clinicId,
      patientId: patient.id,
      branchId: branch.id,
      membershipId: staffId,
      asked: lines,
      items,
      grossPaise,
      discountPaise: discount.paise,
      reason: discount.reason,
      date: todayInIndia(now),
      askedAt: now,
    });
    return {
      result: { requestId },
      audit: [
        {
          entityType: 'discount_request',
          entityId: patient.id,
          after: { items, grossPaise, discountPaise: discount.paise, reason: discount.reason },
        },
      ],
    };
  },
});

async function stateOf(tx: TenantTx, requestId: string) {
  const decisions = await discountDecisionsFor(tx, [requestId]);
  const billed = (await billsOfDiscountRequests(tx, [requestId])).length > 0;
  return discountState(decisions, billed);
}

/** A request may be answered or billed only on the day it was made, by someone at that branch. */
async function todays(tx: TenantTx, staffId: string, requestId: string) {
  const request = await discountRequestById(tx, requestId);
  if (!request) throw new AppError('not_found', 'That request was not found.');
  if (request.date !== todayInIndia(new Date())) {
    throw new AppError('conflict', 'That request was for an earlier day. Ask again.');
  }
  await branchOfStaff(tx, staffId, request.branchId);
  return request;
}

export const decideDiscount = defineCommand({
  permission: may.decideDiscount,
  input: decideDiscountInput,
  async run({ tx, actor, input: { requestId, approve } }) {
    const { staffId } = staffOf(actor);
    await holdPatients(tx);
    const request = await todays(tx, staffId, requestId);
    if ((await stateOf(tx, requestId)) !== 'waiting') {
      throw new AppError('conflict', 'That request has already been answered.');
    }
    await addDiscountDecision(tx, {
      clinicId: actor.clinicId,
      requestId,
      membershipId: staffId,
      approved: approve,
      decidedAt: new Date(),
    });
    return {
      result: { requestId, approve },
      audit: [
        {
          entityType: 'discount_request',
          entityId: request.patientId,
          after: { approved: approve, discountPaise: request.discountPaise },
        },
      ],
    };
  },
});

/** The bill exactly as it was approved: nothing of it comes from the device issuing it. */
export const issueApprovedBill = (point: IssuingPoint) =>
  defineCommand({
    permission: may.issueBills,
    input: issueApprovedBillInput,
    async run({ tx, actor, input: { requestId } }) {
      await holdPatients(tx);
      const request = await todays(tx, staffOf(actor).staffId, requestId);
      const state = await stateOf(tx, requestId);
      if (state === 'billed') {
        throw new AppError('conflict', 'A bill has already been issued on that approval.');
      }
      if (state !== 'approved') {
        throw new AppError('forbidden', 'The owner has not approved that discount.');
      }
      const { patientId, branchId, asked, discountPaise: paise, reason } = request;
      return writeBill(tx, actor, point, {
        patientId,
        branchId,
        lines: asked,
        discount: { paise, reason, requestId },
      });
    },
  });

/** Today's requests at the branches this person works at. */
async function mine(tx: TenantTx, staffId: string) {
  const member = await findMembership(tx, staffId);
  const rows = (await discountRequestsOn(tx, todayInIndia(new Date()))).filter(
    (row) => !member || member.branches === 'all' || member.branches.includes(row.branchId),
  );
  const ids = rows.map((row) => row.id);
  const decisions = await discountDecisionsFor(tx, ids);
  const billed = await billsOfDiscountRequests(tx, ids);
  return rows.map((row) => {
    const own = decisions.filter((one) => one.requestId === row.id);
    const billNumber = billed.find((one) => one.requestId === row.id)?.number ?? null;
    const state = discountState(own, billNumber !== null);
    // A refusal, where there is one, is what stands.
    const answer = own.find((one) => !one.approved) ?? own[0];
    return { row, state, billNumber, decidedBy: answer?.membershipId };
  });
}

export const readDiscountRequests = defineQuery({
  permission: may.readDiscounts,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const found = await mine(tx, staffOf(actor).staffId);
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const rows: DiscountRequestRow[] = found.map((one) => one.row);
    const patientIds = [...new Set(rows.map((row) => row.patientId))];
    const patients = await currentPatientsById(tx, patientIds);
    const requests: DiscountRequest[] = found.map(({ row, state, billNumber, decidedBy }) => ({
      id: row.id,
      patientId: row.patientId,
      patientName: patients.get(row.patientId)?.fullName ?? '',
      items: row.items,
      grossPaise: row.grossPaise,
      discountPaise: row.discountPaise,
      reason: row.reason,
      askedBy: staff.get(row.membershipId) ?? null,
      askedAt: row.askedAt.toISOString(),
      state,
      decidedBy: decidedBy ? (staff.get(decidedBy) ?? null) : null,
      billNumber,
    }));
    const result: DiscountRequests = { requests };
    return {
      result,
      viewed: patientIds.map((entityId) => ({ entityType: 'discount_request', entityId })),
    };
  },
});

export const readDiscountsWaiting = defineQuery({
  permission: may.readDiscounts,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const result: DiscountsWaiting = { waiting: 0, approved: 0, refused: 0, billed: 0 };
    for (const { state } of await mine(tx, staffOf(actor).staffId)) result[state] += 1;
    return { result, viewed: [] };
  },
});
