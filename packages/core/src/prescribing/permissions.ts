import type { Permission } from '../permissions.ts';

const prescribers = (action: string): Permission => ({ action, roles: ['doctor', 'pharmacist'] });

/**
 * The medicine catalogue. It names no patient. Those who prescribe and dispense keep it; the owner
 * may read it, and so what the activity log says was changed.
 */
export const MEDICINE_PERMISSIONS = {
  readMedicines: { action: 'medicine.read', roles: ['owner', 'doctor', 'pharmacist'] },
  addMedicine: prescribers('medicine.add'),
  removeMedicine: prescribers('medicine.remove'),
} satisfies Record<string, Permission>;

/** Prescriptions are clinical records: only doctors see, write and sign them. */
export const PRESCRIPTION_PERMISSIONS = {
  readPrescriptions: { action: 'prescription.read', roles: ['doctor'] },
  writePrescriptions: { action: 'prescription.write', roles: ['doctor'] },
  signPrescriptions: { action: 'prescription.sign', roles: ['doctor'] },
} satisfies Record<string, Permission>;
