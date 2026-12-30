import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { findBrokenAuditEntries, memberships, users } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { execute, query, type Command, type Json } from '../pipeline/command.ts';
import {
  addBranch,
  addStaff,
  createClinic,
  renameClinic,
  updateBranch,
  updateStaff,
} from './commands.ts';
import { listStaff, readClinic } from './queries.ts';

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase();
}, 60_000);
afterAll(() => test.database.close());

const branch = {
  name: 'Main',
  address: '1 Example Road',
  city: 'Pune',
  state: 'Maharashtra',
  pinCode: '411001',
  phone: '020 5550 0000',
};

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  actor: Actor,
  input: unknown,
) => execute(test.database, command, { actor, input, idempotencyKey: newId() });

/** A clinic of its own for each test, with its owner signed in. */
async function newClinic(phone = '5550000001') {
  const clinicId = newId();
  const system: Actor = { kind: 'system', clinicId };
  const created = await run(createClinic, system, {
    name: 'Test Clinic',
    branch,
    owner: { fullName: 'Dr. Owner', phone, registrationNumber: 'DEMO-1', isDoctor: true },
  });
  const owner = as(clinicId, created.staffId, 'owner', 'doctor');
  return { ...created, clinicId, system, owner };
}

const as = (clinicId: string, staffId: string, ...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId,
  staffId,
  roles,
});

const staffOf = (actor: Actor) => query(test.database, listStaff, { actor, input: {} });
const clinicOf = (actor: Actor) => query(test.database, readClinic, { actor, input: {} });
const receptionist = { fullName: 'Asha', phone: '5550000002', roles: ['receptionist'] };
const refused = (code: string) => ({ code });

describe('a new clinic', () => {
  it('has a branch and an owner who is also a doctor, all audited', async () => {
    const { owner, clinicId, staffId, branchId } = await newClinic();
    expect(await clinicOf(owner)).toMatchObject({
      name: 'Test Clinic',
      branches: [{ id: branchId, phone: '02055500000', active: true }],
    });
    expect(await staffOf(owner)).toEqual([
      {
        id: staffId,
        fullName: 'Dr. Owner',
        phone: '+915550000001',
        roles: ['owner', 'doctor'],
        registrationNumber: 'DEMO-1',
        branches: 'all',
        active: true,
      },
    ]);
    const entries = await test.asOwner<{ entity_type: string; actor_kind: string }>(
      'select entity_type, actor_kind from audit_log where clinic_id = $1 order by seq',
      [clinicId],
    );
    expect(entries.map((entry) => entry.entity_type)).toEqual(['clinic', 'branch', 'staff']);
    expect(entries[0]?.actor_kind).toBe('system');
    expect(await test.database.withTenant(clinicId, findBrokenAuditEntries)).toEqual([]);
  });

  it('is made only by the server, and only once', async () => {
    const { owner, system } = await newClinic();
    const input = {
      name: 'Again',
      branch,
      owner: { fullName: 'Other', phone: '5550000009', isDoctor: false },
    };
    await expect(run(createClinic, owner, input)).rejects.toMatchObject(refused('forbidden'));
    await expect(run(createClinic, system, input)).rejects.toMatchObject(refused('conflict'));
  });
});

describe('staff', () => {
  it('can work at chosen branches, and be changed and deactivated', async () => {
    const { owner, clinicId } = await newClinic();
    const { branchId } = await run(addBranch, owner, { ...branch, name: 'Second' });
    const added = await run(addStaff, owner, { ...receptionist, branches: [branchId] });
    const find = async () => (await staffOf(owner)).find((one) => one.id === added.staffId);
    expect(await find()).toMatchObject({ branches: [branchId], active: true });

    await run(updateStaff, owner, {
      ...receptionist,
      staffId: added.staffId,
      phone: '5550000003',
      roles: ['receptionist', 'pharmacist'],
      branches: 'all',
      active: false,
    });
    expect(await find()).toMatchObject({
      phone: '+915550000003',
      roles: ['receptionist', 'pharmacist'],
      branches: 'all',
      active: false,
    });
    const [entry] = await test.asOwner(
      `select before_data, after_data, actor_id from audit_log
       where clinic_id = $1 and action = 'staff.update'`,
      [clinicId],
    );
    expect(entry).toMatchObject({
      actor_id: owner.kind === 'staff' && owner.staffId,
      before_data: { phone: '+915550000002', branches: [branchId], active: true },
      after_data: { phone: '+915550000003', branches: 'all', active: false },
    });
  });

  it('is not added twice, with a number already used, or without what is needed', async () => {
    const { owner } = await newClinic();
    const request = { actor: owner, input: receptionist, idempotencyKey: newId() };
    const first = await execute(test.database, addStaff, request);
    expect(await execute(test.database, addStaff, request)).toEqual(first);
    await expect(run(addStaff, owner, receptionist)).rejects.toMatchObject(refused('conflict'));
    const doctor = { fullName: 'No Number', phone: '5550000004', roles: ['doctor'] };
    await expect(run(addStaff, owner, doctor)).rejects.toMatchObject(refused('validation_failed'));
    await expect(
      run(addStaff, owner, { ...receptionist, phone: '5550000005', branches: [newId()] }),
    ).rejects.toMatchObject(refused('not_found'));
    expect(await staffOf(owner)).toHaveLength(2);
  });

  it('always includes an owner', async () => {
    const { owner, staffId } = await newClinic();
    const change = {
      staffId,
      fullName: 'Dr. Owner',
      phone: '5550000001',
      roles: ['doctor'],
      registrationNumber: 'DEMO-1',
      branches: 'all',
      active: true,
    };
    await expect(run(updateStaff, owner, change)).rejects.toMatchObject(refused('conflict'));

    await run(addStaff, owner, { ...receptionist, roles: ['owner'] });
    await run(updateStaff, owner, change);
    expect((await staffOf(owner)).map((one) => one.roles)).toContainEqual(['doctor']);
  });
});

describe('branches', () => {
  it('can be renamed and closed, but not all of them', async () => {
    const { owner, branchId } = await newClinic();
    const close = { ...branch, branchId, active: false };
    await expect(run(updateBranch, owner, close)).rejects.toMatchObject(refused('conflict'));
    await run(addBranch, owner, { ...branch, name: 'Second' });
    await run(updateBranch, owner, close);
    await run(renameClinic, owner, { name: 'Renamed' });
    expect(await clinicOf(owner)).toMatchObject({
      name: 'Renamed',
      branches: [{ active: false }, { name: 'Second', active: true }],
    });
  });
});

describe('who may', () => {
  it('lets only an owner change or list staff, and any staff read the clinic', async () => {
    const { owner, clinicId, branchId, staffId } = await newClinic();
    const others = as(clinicId, newId(), 'doctor', 'receptionist', 'pharmacist', 'lab');
    const attempts = [
      () => run(renameClinic, others, { name: 'X' }),
      () => run(addBranch, others, branch),
      () => run(updateBranch, others, { ...branch, branchId, active: true }),
      () => run(addStaff, others, receptionist),
      () => run(updateStaff, others, { ...receptionist, staffId, branches: 'all', active: true }),
      () => staffOf(others),
    ];
    for (const attempt of attempts)
      await expect(attempt()).rejects.toMatchObject(refused('forbidden'));
    expect(await clinicOf(others)).toMatchObject({ name: 'Test Clinic' });
    expect(await staffOf(owner)).toHaveLength(1);
  });
});

describe('two clinics', () => {
  it('share one sign-in for a number, and nothing else', async () => {
    const first = await newClinic('5550000010');
    const second = await newClinic('5550000010');
    const seen = (clinicId: string) =>
      test.database.withTenant(clinicId, async (tx) => ({
        users: await tx.select().from(users),
        members: await tx.select().from(memberships),
      }));
    const one = await seen(first.clinicId);
    const two = await seen(second.clinicId);
    expect(one.users).toHaveLength(1);
    expect(one.users[0]?.id).toBe(two.users[0]?.id);
    expect(one.members.map((member) => member.id)).toEqual([first.staffId]);
    expect(await test.countAsApplication('users')).toBe(0);
    expect(await test.countAsApplication('memberships')).toBe(0);
  });

  it('cannot reach each other’s staff or branches', async () => {
    const first = await newClinic();
    const second = await newClinic();
    const change = { ...receptionist, staffId: first.staffId, branches: 'all', active: false };
    await expect(run(updateStaff, second.owner, change)).rejects.toMatchObject(
      refused('not_found'),
    );
    await expect(
      run(addStaff, second.owner, { ...receptionist, branches: [first.branchId] }),
    ).rejects.toMatchObject(refused('not_found'));
    await expect(
      run(updateBranch, second.owner, { ...branch, branchId: first.branchId, active: true }),
    ).rejects.toMatchObject(refused('not_found'));
    expect((await staffOf(first.owner))[0]?.active).toBe(true);
  });
});
