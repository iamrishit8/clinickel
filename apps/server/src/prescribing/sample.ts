/** A complete prescription line, for tests. */
import type { PrescriptionLine } from '@clinickel/contracts';

export const lineOf = (id: string): PrescriptionLine => ({
  id,
  brand: 'Demol',
  salts: [{ name: 'Paracetamol', strength: '500 mg' }],
  form: 'tablet',
  dose: '1 tablet',
  frequency: '1-0-1',
  food: 'after_food',
  duration: { count: 5, unit: 'days' },
  instructions: '',
});
