/** Changes to clinics, branches and staff. Run them through `execute`. */
import {
  addBranchInput,
  addStaffInput,
  createClinicInput,
  renameClinicInput,
  resetSecondFactorInput,
  revokeDeviceInput,
  updateBranchInput,
  updateStaffInput,
} from '@clinickel/contracts';
import {
  AppError,
  checkBranchRemains,
  checkMember,
  checkOwnerRemains,
  IDENTITY_PERMISSIONS as may,
  newId,
  type StaffRole,
} from '@clinickel/core';
import {
  branches,
  clinics,
  deleteSecondFactor,
  endSessions,
  findClinic,
  findDeviceById,
  findMembership,
  forgetDevicePeople,
  forgetMemberEverywhere,
  insertMembership,
  listBranches,
  listMemberships,
  lockClinic,
  updateDevice,
  updateMembership,
  type Membership,
  type TenantTx,
} from '@clinickel/db';
import { eq } from 'drizzle-orm';
import { defineCommand } from '../pipeline/command.ts';

/** Locks the clinic and refuses if there is none: see `lockClinic`. */
async function holdClinic(tx: TenantTx) {
  const clinic = await lockClinic(tx);
  if (!clinic) throw new AppError('not_found', 'This clinic was not found.');
  return clinic;
}

async function checkStaffDetails(tx: TenantTx, member: Membership, others: Membership[]) {
  checkMember(member);
  if (others.some((other) => other.phone === member.phone)) {
    throw new AppError('conflict', 'Someone in this clinic already uses that mobile number.');
  }
  if (member.branches === 'all') return;
  const known = new Set((await listBranches(tx)).map((branch) => branch.id));
  if (!member.branches.every((id) => known.has(id))) {
    throw new AppError('not_found', 'That branch was not found.');
  }
}

export const createClinic = defineCommand({
  permission: may.createClinic,
  input: createClinicInput,
  async run({ tx, actor, input }) {
    const { clinicId } = actor;
    if (await findClinic(tx)) throw new AppError('conflict', 'This clinic already exists.');
    const branchId = newId();
    const staffId = newId();
    const { isDoctor, ...person } = input.owner;
    const roles: StaffRole[] = isDoctor ? ['owner', 'doctor'] : ['owner'];
    const owner: Membership = { id: staffId, ...person, roles, branches: 'all', active: true };
    checkMember(owner);

    await tx.insert(clinics).values({ id: clinicId, name: input.name });
    await tx.insert(branches).values({ id: branchId, clinicId, ...input.branch });
    await insertMembership(tx, { ...owner, clinicId });
    return {
      result: { branchId, staffId },
      audit: [
        { entityType: 'clinic', entityId: clinicId, after: { name: input.name } },
        { entityType: 'branch', entityId: branchId, after: { ...input.branch, active: true } },
        { entityType: 'staff', entityId: staffId, after: { ...owner } },
      ],
    };
  },
});

export const renameClinic = defineCommand({
  permission: may.renameClinic,
  input: renameClinicInput,
  async run({ tx, actor, input }) {
    const { name } = await holdClinic(tx);
    await tx.update(clinics).set({ name: input.name }).where(eq(clinics.id, actor.clinicId));
    return {
      result: null,
      audit: [
        {
          entityType: 'clinic',
          entityId: actor.clinicId,
          before: { name },
          after: { name: input.name },
        },
      ],
    };
  },
});

export const addBranch = defineCommand({
  permission: may.addBranch,
  input: addBranchInput,
  async run({ tx, actor, input }) {
    await holdClinic(tx);
    const branchId = newId();
    await tx.insert(branches).values({ id: branchId, clinicId: actor.clinicId, ...input });
    return {
      result: { branchId },
      audit: [{ entityType: 'branch', entityId: branchId, after: { ...input, active: true } }],
    };
  },
});

export const updateBranch = defineCommand({
  permission: may.updateBranch,
  input: updateBranchInput,
  async run({ tx, input }) {
    await holdClinic(tx);
    const all = await listBranches(tx);
    const { branchId, ...after } = input;
    const found = all.find((branch) => branch.id === branchId);
    if (!found) throw new AppError('not_found', 'That branch was not found.');
    const otherOpen = all.filter((branch) => branch.active && branch.id !== branchId).length;
    checkBranchRemains(found.active && !after.active, otherOpen);

    await tx.update(branches).set(after).where(eq(branches.id, branchId));
    const { name, address, city, state, pinCode, phone, active } = found;
    const before = { name, address, city, state, pinCode, phone, active };
    return {
      result: null,
      audit: [{ entityType: 'branch', entityId: branchId, before, after }],
    };
  },
});

export const addStaff = defineCommand({
  permission: may.addStaff,
  input: addStaffInput,
  async run({ tx, actor, input }) {
    await holdClinic(tx);
    const member: Membership = { id: newId(), ...input, active: true };
    await checkStaffDetails(tx, member, await listMemberships(tx));
    await insertMembership(tx, { ...member, clinicId: actor.clinicId });
    return {
      result: { staffId: member.id },
      audit: [{ entityType: 'staff', entityId: member.id, after: { ...member } }],
    };
  },
});

export const updateStaff = defineCommand({
  permission: may.updateStaff,
  input: updateStaffInput,
  async run({ tx, actor, input }) {
    await holdClinic(tx);
    const everyone = await listMemberships(tx);
    const { staffId, ...details } = input;
    const before = everyone.find((member) => member.id === staffId);
    if (!before) throw new AppError('not_found', 'That person was not found.');
    const after: Membership = { id: staffId, ...details };
    const others = everyone.filter((member) => member.id !== staffId);
    await checkStaffDetails(tx, after, others);
    const otherOwners = others.filter((o) => o.active && o.roles.includes('owner')).length;
    checkOwnerRemains(before, after, otherOwners);

    await updateMembership(tx, actor.clinicId, after);
    // Signed out at once, and for good: coming back must take a fresh code by text.
    if (!after.active || after.phone !== before.phone) {
      await endSessions(tx, { membershipId: staffId }, new Date());
      await forgetMemberEverywhere(tx, staffId);
    }
    return {
      result: null,
      audit: [
        { entityType: 'staff', entityId: staffId, before: { ...before }, after: { ...after } },
      ],
    };
  },
});

export const revokeDevice = defineCommand({
  permission: may.revokeDevice,
  input: revokeDeviceInput,
  async run({ tx, input: { deviceId } }) {
    const device = await findDeviceById(tx, deviceId);
    if (!device || device.revokedAt) {
      throw new AppError('not_found', 'That device was not found.');
    }
    const at = new Date();
    await updateDevice(tx, deviceId, { revokedAt: at });
    await endSessions(tx, { deviceId }, at);
    await forgetDevicePeople(tx, deviceId);
    return {
      result: null,
      audit: [{ entityType: 'device', entityId: deviceId, before: { name: device.name } }],
    };
  },
});

/** For an owner who has lost their authenticator. They add a new one at their next sign-in. */
export const resetSecondFactor = defineCommand({
  permission: may.resetSecondFactor,
  input: resetSecondFactorInput,
  async run({ tx, actor, input: { staffId } }) {
    // Their own would let an unlocked screen swap in someone else's authenticator.
    if (actor.kind === 'staff' && actor.staffId === staffId) {
      throw new AppError('forbidden', 'Another owner must reset your authenticator.');
    }
    if (!(await findMembership(tx, staffId))) {
      throw new AppError('not_found', 'That person was not found.');
    }
    await deleteSecondFactor(tx, staffId);
    await endSessions(tx, { membershipId: staffId }, new Date());
    return { result: null, audit: [{ entityType: 'staff', entityId: staffId }] };
  },
});
