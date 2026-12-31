import { describe, expect, it } from 'vitest';
import { AUDIT_PERMISSIONS } from './audit.ts';
import { CLINICAL_PERMISSIONS } from './encounters/permissions.ts';
import { STAFF_ROLES } from './people.ts';
import { SECTIONS, sectionsFor } from './sections.ts';

describe('sectionsFor', () => {
  it('gives every role a start page and no section twice', () => {
    for (const role of STAFF_ROLES) {
      const sections = sectionsFor([role]);
      expect(sections[0]).toBe('today');
      expect(new Set(sections).size).toBe(sections.length);
    }
  });

  it('leaves no section unreachable', () => {
    const reachable = new Set(STAFF_ROLES.flatMap((role) => sectionsFor([role])));
    expect([...reachable].sort()).toEqual([...SECTIONS].sort());
  });

  it('offers consultations to exactly the roles that may read clinical notes', () => {
    expect(STAFF_ROLES.filter((role) => sectionsFor([role]).includes('consultations'))).toEqual(
      CLINICAL_PERMISSIONS.readNotes.roles,
    );
  });

  it('keeps settings with the owner', () => {
    expect(STAFF_ROLES.filter((role) => sectionsFor([role]).includes('settings'))).toEqual([
      'owner',
    ]);
  });

  it('offers the activity log to exactly the roles that may read it', () => {
    expect(STAFF_ROLES.filter((role) => sectionsFor([role]).includes('activity'))).toEqual(
      AUDIT_PERMISSIONS.read.roles,
    );
  });

  it('offers a person with two roles the screens of both, once each', () => {
    const both = sectionsFor(['owner', 'doctor']);
    expect(both).toContain('consultations');
    expect(new Set(both).size).toBe(both.length);
    expect(both.slice(0, 2)).toEqual(sectionsFor(['owner']).slice(0, 2));
  });
});
