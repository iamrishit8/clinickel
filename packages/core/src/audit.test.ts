import { describe, expect, it } from 'vitest';
import { canSeeAuditDetails, isPatientRecord, isViewAction } from './audit.ts';
import type { StaffRole } from './people.ts';

const staff = (...roles: StaffRole[]) => ({
  kind: 'staff' as const,
  clinicId: 'c',
  staffId: 's',
  roles,
});

describe('canSeeAuditDetails', () => {
  it('keeps what is written in clinical notes from an owner who is not a doctor', () => {
    expect(canSeeAuditDetails(staff('owner'), 'clinical_note')).toBe(false);
    expect(canSeeAuditDetails(staff('owner', 'doctor'), 'clinical_note')).toBe(true);
    expect(canSeeAuditDetails(staff('owner'), 'staff')).toBe(true);
  });

  it('hides the values of a kind nobody has listed', () => {
    for (const kind of ['something_new', 'constructor', 'toString']) {
      expect(canSeeAuditDetails(staff('owner', 'doctor'), kind)).toBe(false);
    }
  });
});

it('tells looking from changing, and patient records from the clinic’s own', () => {
  expect(['patient.read', 'patient.search', 'staff.list'].every(isViewAction)).toBe(true);
  expect(['patient.register', 'session.start', 'pin.set'].some(isViewAction)).toBe(false);
  expect(isPatientRecord('patient')).toBe(true);
  expect(isPatientRecord('something_new')).toBe(true);
  expect(isPatientRecord('staff')).toBe(false);
});
