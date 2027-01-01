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
