import type { Actor, StaffRole } from '@clinickel/core';
import { newId } from '@clinickel/core';
import { appendAudit, DEMO_CLINIC_ID, seedDemoClinic, type NewAuditEntry } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renameClinic } from '../identity/commands.ts';
import { listStaff } from '../identity/queries.ts';
import { execute, query } from '../pipeline/command.ts';
import { AUDIT_PAGE_SIZE, checkAudit, readAudit } from './queries.ts';

let test: TestDatabase;
let owner: Extract<Actor, { kind: 'staff' }>;
let patient: { id: string; name: string };
const noteId = newId();
const otherClinic = newId();

const as = (...roles: StaffRole[]) => ({ ...owner, roles });
const read = (input: Record<string, unknown> = {}, actor: Actor = owner) =>
  query(test.database, readAudit, { actor, input });
const append = (...entries: Omit<NewAuditEntry, 'clinicId' | 'actorKind'>[]) =>
  test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
    appendAudit(
      tx,
      entries.map((entry) => ({ ...entry, clinicId: DEMO_CLINIC_ID, actorKind: 'staff' })),
    ),
  );

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const staff = await query(test.database, listStaff, {
    actor: { kind: 'staff', clinicId: DEMO_CLINIC_ID, staffId: newId(), roles: ['owner'] },
    input: {},
  });
  const first = staff.find((member) => member.roles.includes('owner'));
  if (!first) throw new Error('No demo owner');
  owner = { kind: 'staff', clinicId: DEMO_CLINIC_ID, staffId: first.id, roles: ['owner'] };
  const [row] = (
    (await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      tx.execute('select id, full_name as name from patients order by id limit 1'),
    )) as unknown as { rows: { id: string; name: string }[] }
  ).rows;
  if (!row) throw new Error('No demo patient');
  patient = row;
  await execute(test.database, renameClinic, { actor: owner, input: { name: 'New Name Clinic' } });
}, 120_000);
afterAll(() => test.database.close());

describe('the audit log', () => {
  it('says who changed what, with before and after', async () => {
    const { entries, people } = await read({ entityType: 'clinic' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'clinic.rename',
      entityName: 'New Name Clinic',
      after: { name: 'New Name Clinic' },
      hidden: false,
    });
    expect(entries[0]?.before).toHaveProperty('name');
    expect(entries[0]?.actorName).toBe(people.find((one) => one.id === owner.staffId)?.name);
  });

  it('keeps clinical values from an owner who is not a doctor', async () => {
    await append({
      actorId: owner.staffId,
      action: 'clinical_note.write',
      entityType: 'clinical_note',
      entityId: noteId,
      after: { diagnosis: 'private words' },
    });
    const asOwner = await read({ entityId: noteId });
    expect(asOwner.entries[0]).toMatchObject({ after: null, before: null, hidden: true });
    expect(JSON.stringify(asOwner)).not.toContain('private words');
    const asDoctor = await read({ entityId: noteId }, as('owner', 'doctor'));
    expect(asDoctor.entries[0]).toMatchObject({ hidden: false });
    expect(JSON.stringify(asDoctor)).toContain('private words');
  });

  it('records that a patient’s record was seen here, once for each patient shown', async () => {
    const seen = () => read({ entityId: patient.id, kind: 'views' });
    await append(
      ...['patient.register', 'patient.update'].map((action) => ({
        actorId: owner.staffId,
        action,
        entityType: 'patient',
        entityId: patient.id,
        after: { fullName: patient.name },
      })),
    );
    const shown = await read({ entityId: patient.id, kind: 'changes' });
    expect(shown.entries.map((entry) => entry.entityName)).toEqual([patient.name, patient.name]);
    // This look shows the one view recorded above, and records another.
    expect((await seen()).entries.map((entry) => entry.action)).toEqual(['audit.read']);
    expect((await seen()).entries).toHaveLength(2);
  });

  it('filters by person, kind and day in India', async () => {
    const stranger = newId();
    expect((await read({ actorId: stranger })).entries).toEqual([]);
    const mine = await read({ actorId: owner.staffId, kind: 'changes' });
    expect(mine.entries.length).toBeGreaterThan(0);
    expect(mine.entries.every((entry) => entry.action !== 'audit.read')).toBe(true);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    expect((await read({ from: today, to: today })).entries.length).toBeGreaterThan(0);
    expect((await read({ to: '2020-01-01' })).entries).toEqual([]);
    expect((await read({ from: '2099-01-01' })).entries).toEqual([]);
  });

  it('comes in pages, newest first, with nothing missed or repeated', async () => {
    const entityId = newId();
    await append(
      ...Array.from({ length: AUDIT_PAGE_SIZE + 3 }, () => ({
        actorId: owner.staffId,
        action: 'branch.update',
        entityType: 'branch',
        entityId,
      })),
    );
    const first = await read({ entityId });
    const second = await read({ entityId, before: String(first.next) });
    const numbers = [...first.entries, ...second.entries].map((entry) => entry.seq);
    expect(numbers).toHaveLength(AUDIT_PAGE_SIZE + 3);
    expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => b - a));
    expect(second.next).toBeNull();
  });

  it('is for the owner alone', async () => {
    await expect(read({}, as('doctor', 'receptionist', 'accountant'))).rejects.toThrow(
      'permission',
    );
  });

  it('shows nothing of another clinic', async () => {
    const page = await read({}, { ...owner, clinicId: otherClinic });
    expect(page).toMatchObject({ entries: [], people: [], names: {} });
  });

  it('refuses filters it does not know', async () => {
    await expect(read({ clinicId: otherClinic })).rejects.toThrow('missing or incorrect');
    await expect(read({ from: 'yesterday' })).rejects.toThrow('missing or incorrect');
  });

  it('reports an entry altered behind the application’s back', async () => {
    const check = () => query(test.database, checkAudit, { actor: owner, input: {} });
    expect((await check()).broken).toEqual([]);
    await test.asOwner("update audit_log set action = 'clinic.read' where seq = 1");
    expect((await check()).broken).toContain(1);
  });
});
