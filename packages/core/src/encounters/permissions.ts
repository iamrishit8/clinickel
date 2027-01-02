import type { Permission } from '../permissions.ts';

const doctorOnly = (action: string): Permission => ({ action, roles: ['doctor'] });

/**
 * Clinical notes: what a doctor writes about a patient. Hidden from every other role, the owner
 * included, unless that person is also a doctor. Screens that show or change notes use these.
 */
export const CLINICAL_PERMISSIONS = {
  readNotes: doctorOnly('clinical_note.read'),
  writeNotes: doctorOnly('clinical_note.write'),
  /** Sending a recording to the speech service to be written out. */
  dictate: doctorOnly('dictation.send'),
  /** Keeping what the reader answered. */
  recordReading: { action: 'paper_reading.record', roles: [], system: true },
} satisfies Record<string, Permission>;
