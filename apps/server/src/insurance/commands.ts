/**
 * Policies, claims and what happens to them. A claim and its entries are only ever added, and
 * nothing here is sent to an insurer: the clinic or the patient hands the papers over.
 */
import {
  claimStatusInput,
  prepareClaimInput,
  releaseInput,
  savePolicyInput,
} from '@clinickel/contracts';
import {
  AppError,
  holdsBills,
  INSURANCE_PERMISSIONS as may,
  looksLikeCardNumber,
  needsClaimAmount,
  needsClaimNote,
  nextStatuses,
  todayInIndia,
} from '@clinickel/core';
import {
  addClaim,
  addClaimEvent,
  addClaimRelease,
  addPolicy,
  billsByIds,
  certificatesFor,
  changePolicy,
  claimById,
  claimEventsFor,
  claimsFor,
  creditNotesForBills,
  patientGroup,
  policiesFor,
  signedFor,
  type ClaimRow,
  type TenantTx,
} from '@clinickel/db';
import { branchOfStaff } from '../billing/commands.ts';
import { holdPatients, inUse } from '../patients/commands.ts';
import { defineCommand, staffOf } from '../pipeline/command.ts';

const groupIds = async (tx: TenantTx, patientId: string) =>
  (await patientGroup(tx, patientId)).map((record) => record.id);

export const savePolicy = defineCommand({
  permission: may.savePolicies,
  input: savePolicyInput,
  async run({ tx, actor, input: { policyId, patientId, ...details } }) {
    await holdPatients(tx);
    await inUse(tx, patientId);
    if (details.validFrom && details.validTo && details.validTo < details.validFrom) {
      throw new AppError('validation_failed', 'The policy ends before it starts.');
    }
    if (looksLikeCardNumber(details.policyNumber)) {
      throw new AppError('validation_failed', 'Never enter a bank card number.');
    }
    const all = await policiesFor(tx, await groupIds(tx, patientId));
    const before = all.find((one) => one.id === policyId);
    if (policyId && !before) throw new AppError('not_found', 'That policy was not found.');
    let id = policyId;
    if (id) await changePolicy(tx, id, details);
    else id = await addPolicy(tx, { clinicId: actor.clinicId, patientId, ...details });
    return {
      result: { policyId: id },
      audit: [
        {
          entityType: 'insurance_policy',
          entityId: patientId,
          ...(before && {
            before: {
              insurer: before.insurer,
              policyNumber: before.policyNumber,
              active: before.active,
            },
          }),
          after: {
            insurer: details.insurer,
            policyNumber: details.policyNumber,
            active: details.active,
          },
        },
      ],
    };
  },
});

/** Bills of these that a claim of the person already holds. */
async function held(tx: TenantTx, patientIds: string[], except?: string) {
  const others = (await claimsFor(tx, patientIds)).filter((one) => one.id !== except);
  const events = await claimEventsFor(
    tx,
    others.map((one) => one.id),
  );
  return new Set(
    others
      .filter((one) =>
        holdsBills(events.filter((event) => event.claimId === one.id).at(-1)?.status ?? 'prepared'),
      )
      .flatMap((one) => one.billIds),
  );
}

export const prepareClaim = defineCommand({
  permission: may.prepareClaims,
  input: prepareClaimInput,
  async run({ tx, actor, input: { patientId, policyId, billIds } }) {
    const { staffId } = staffOf(actor);
    await holdPatients(tx);
    await inUse(tx, patientId);
    const patientIds = await groupIds(tx, patientId);
    const policy = (await policiesFor(tx, patientIds)).find((one) => one.id === policyId);
    if (!policy?.active) throw new AppError('not_found', 'That policy was not found.');
    const chosen = [...new Set(billIds)];
    const bills = await billsByIds(tx, chosen);
    if (
      bills.length !== chosen.length ||
      bills.some((one) => !patientIds.includes(one.patientId))
    ) {
      throw new AppError('not_found', 'That bill was not found.');
    }
    const [first] = bills;
    if (!first || bills.some((one) => one.branchId !== first.branchId)) {
      throw new AppError('validation_failed', 'Claim each branch’s bills separately.');
    }
    await branchOfStaff(tx, staffId, first.branchId);
    if ((await creditNotesForBills(tx, chosen)).length > 0) {
      throw new AppError('conflict', 'A cancelled bill cannot be claimed.');
    }
    const taken = await held(tx, patientIds);
    if (chosen.some((id) => taken.has(id))) {
      throw new AppError('conflict', 'One of these bills is already on another claim.');
    }
    const claimedPaise = bills.reduce((total, one) => total + one.totalPaise, 0);
    if (claimedPaise === 0) {
      throw new AppError('validation_failed', 'There is nothing to claim on these bills.');
    }
    const now = new Date();
    const claimId = await addClaim(tx, {
      clinicId: actor.clinicId,
      patientId,
      branchId: first.branchId,
      membershipId: staffId,
      policyId,
      policy: {
        insurer: policy.insurer,
        tpa: policy.tpa,
        policyNumber: policy.policyNumber,
        memberId: policy.memberId,
        holderName: policy.holderName,
        relation: policy.relation,
        employer: policy.employer,
        validFrom: policy.validFrom,
        validTo: policy.validTo,
      },
      billIds: chosen,
      claimedPaise,
      preparedAt: now,
    });
    await addClaimEvent(tx, {
      clinicId: actor.clinicId,
      claimId,
      membershipId: staffId,
      status: 'prepared',
      date: todayInIndia(now),
      at: now,
    });
    return {
      result: { claimId },
      audit: [
        {
          entityType: 'claim',
          entityId: patientId,
          after: {
            claim: claimId,
            insurer: policy.insurer,
            bills: bills.map((one) => one.number),
            claimedPaise,
          },
        },
      ],
    };
  },
});

async function found(tx: TenantTx, claimId: string): Promise<ClaimRow> {
  const claim = await claimById(tx, claimId);
  if (!claim) throw new AppError('not_found', 'That claim was not found.');
  return claim;
}

export const setClaimStatus = defineCommand({
  permission: may.updateClaims,
  input: claimStatusInput,
  async run({ tx, actor, input }) {
    const { staffId } = staffOf(actor);
    const { claimId, status, amountPaise, reference, note } = input;
    await holdPatients(tx);
    const claim = await found(tx, claimId);
    await branchOfStaff(tx, staffId, claim.branchId);
    const now = new Date();
    const today = todayInIndia(now);
    const date = input.date ?? today;
    const current = (await claimEventsFor(tx, [claimId])).at(-1)?.status ?? 'prepared';
    if (current !== input.seen) {
      throw new AppError('conflict', 'The claim’s status has changed. Look again.');
    }
    if (!nextStatuses(current).includes(status)) {
      throw new AppError('conflict', 'The claim cannot go to that status from here.');
    }
    if (date > today) throw new AppError('validation_failed', 'That date has not come yet.');
    if (needsClaimAmount(status)) {
      if (!amountPaise) throw new AppError('validation_failed', 'Enter the insurer’s amount.');
      if (amountPaise > claim.claimedPaise) {
        throw new AppError('validation_failed', 'That is more than was claimed.');
      }
    }
    if (needsClaimNote(current, status) && !note) {
      throw new AppError('validation_failed', 'Write why.');
    }
    if (reference && looksLikeCardNumber(reference)) {
      throw new AppError('validation_failed', 'Never enter a card number.');
    }
    // Taking up a refused or withdrawn claim again must not claim a bill twice.
    if (!holdsBills(current) && holdsBills(status)) {
      const taken = await held(tx, await groupIds(tx, claim.patientId), claimId);
      if (claim.billIds.some((id) => taken.has(id))) {
        throw new AppError('conflict', 'One of these bills is now on another claim.');
      }
    }
    await addClaimEvent(tx, {
      clinicId: actor.clinicId,
      claimId,
      membershipId: staffId,
      status,
      date,
      amountPaise: needsClaimAmount(status) ? amountPaise : null,
      reference: reference ?? null,
      note: note ?? null,
      at: now,
    });
    return {
      result: { claimId },
      audit: [
        {
          entityType: 'claim',
          entityId: claim.patientId,
          before: { status: current },
          after: {
            claim: claimId,
            status,
            ...(amountPaise !== undefined && needsClaimAmount(status) && { amountPaise }),
          },
        },
      ],
    };
  },
});

export const releaseToClaim = defineCommand({
  permission: may.releaseToClaims,
  input: releaseInput,
  async run({ tx, actor, input: { claimId, diagnosis, ...chosen } }) {
    const { staffId } = staffOf(actor);
    await holdPatients(tx);
    const claim = await found(tx, claimId);
    const patientIds = await groupIds(tx, claim.patientId);
    const prescriptionIds = [...new Set(chosen.prescriptionIds)];
    const certificateIds = [...new Set(chosen.certificateIds)];
    const signed = new Set((await signedFor(tx, patientIds)).map((one) => one.id));
    const issued = new Set((await certificatesFor(tx, patientIds)).map((one) => one.id));
    if (
      !prescriptionIds.every((id) => signed.has(id)) ||
      !certificateIds.every((id) => issued.has(id))
    ) {
      throw new AppError('not_found', 'That paper is not one of this patient’s.');
    }
    await addClaimRelease(tx, {
      clinicId: actor.clinicId,
      claimId,
      membershipId: staffId,
      diagnosis,
      prescriptionIds,
      certificateIds,
      releasedAt: new Date(),
    });
    return {
      result: { claimId },
      audit: [
        {
          entityType: 'claim',
          entityId: claim.patientId,
          after: { claim: claimId, diagnosis, prescriptionIds, certificateIds },
        },
      ],
    };
  },
});
