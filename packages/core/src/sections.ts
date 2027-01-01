import type { StaffRole } from './people.ts';

/** The parts of the staff app. */
export const SECTIONS = [
  'today',
  'queue',
  'appointments',
  'patients',
  'consultations',
  'messages',
  'follow-ups',
  'pharmacy',
  'labs',
  'billing',
  'staff',
  'reports',
  'activity',
  'hub',
  'settings',
] as const;
export type Section = (typeof SECTIONS)[number];

/**
 * What each role's navigation offers, most used first: a phone shows the first few directly.
 * This decides what is shown, not what is allowed; every action is still authorised on its own.
 * Consultations hold clinical notes, so only doctors get them.
 */
const ROLE_SECTIONS: Record<StaffRole, readonly Section[]> = {
  owner: [
    'today',
    'reports',
    'billing',
    'queue',
    'appointments',
    'patients',
    'messages',
    'follow-ups',
    'pharmacy',
    'labs',
    'staff',
    'activity',
    'hub',
    'settings',
  ],
  doctor: [
    'today',
    'queue',
    'consultations',
    'patients',
    'appointments',
    'messages',
    'follow-ups',
    'labs',
  ],
  receptionist: ['today', 'queue', 'appointments', 'patients', 'billing', 'messages', 'follow-ups'],
  pharmacist: ['today', 'pharmacy', 'billing'],
  lab: ['today', 'labs', 'patients'],
  accountant: ['today', 'billing', 'reports', 'staff'],
};

/** Everything any of the roles offers, in the order of the first role that names it. */
export function sectionsFor(roles: readonly StaffRole[]): readonly Section[] {
  return [...new Set(roles.flatMap((role) => ROLE_SECTIONS[role]))];
}
