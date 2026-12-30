import { describe, expect, it } from 'vitest';
import { authorise, isAllowed, type Actor, type Permission } from './permissions.ts';

const permission: Permission = { action: 'note.write', roles: ['doctor'] };
const staff = (role: 'doctor' | 'owner'): Actor => ({
  kind: 'staff',
  clinicId: 'clinic',
  staffId: 'staff',
  role,
});
const system: Actor = { kind: 'system', clinicId: 'clinic' };

describe('permissions', () => {
  it('allows only the named roles', () => {
    expect(isAllowed(staff('doctor'), permission)).toBe(true);
    expect(() => authorise(staff('owner'), permission)).toThrow(
      expect.objectContaining({ code: 'forbidden' }),
    );
  });

  it('refuses the system unless the permission says so', () => {
    expect(isAllowed(system, permission)).toBe(false);
    expect(isAllowed(system, { ...permission, system: true })).toBe(true);
  });
});
