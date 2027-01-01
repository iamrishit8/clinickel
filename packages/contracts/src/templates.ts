/** What makes prescribing quick: a doctor's named templates and the medicines they usually write. */
import { z } from 'zod';
import type { MedicineForm, Salt } from './medicines.ts';
import { prescription, type Prescription, type PrescriptionLine } from './prescriptions.ts';

export const MAX_TEMPLATE_NAME = 60;
export const MAX_TEMPLATES = 30;

export const saveTemplateInput = z.strictObject({
  name: z.string().trim().min(1).max(MAX_TEMPLATE_NAME),
  prescription,
});

export const removeTemplateInput = z.strictObject({ templateId: z.uuid() });

export interface PrescriptionTemplate {
  id: string;
  name: string;
  prescription: Prescription;
}

/** How a medicine is taken, without which medicine. */
export type Taking = Pick<
  PrescriptionLine,
  'dose' | 'frequency' | 'food' | 'duration' | 'instructions'
>;

export interface UsualMedicine {
  brand: string | null;
  salts: Salt[];
  form: MedicineForm | null;
  /** On how many prescriptions the doctor has written it. */
  times: number;
  /** How the doctor most often writes it for an adult; null if they never have. */
  usual: Taking | null;
}

/** One doctor's own, and naming no patient. */
export interface PrescribingHabits {
  templates: PrescriptionTemplate[];
  /** Most often written first. */
  medicines: UsualMedicine[];
}
