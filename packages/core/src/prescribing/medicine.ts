import { MEDICINE_FORMS, type Medicine, type Salt } from '@clinickel/contracts';

export { MEDICINE_FORMS, type Salt };

/** `Paracetamol 500 mg + Caffeine 30 mg`. */
export const describeSalts = (salts: Medicine['salts']) =>
  salts.map(({ name, strength }) => (strength ? `${name} ${strength}` : name)).join(' + ');

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}.]/gu, '');

/** Equal for two entries that are the same medicine, however they were typed. */
export const medicineKey = ({
  brand,
  salts,
  form,
}: Pick<Medicine, 'brand' | 'salts'> & { form: Medicine['form'] | null }) =>
  [
    plain(brand ?? ''),
    form,
    ...salts.map(({ name, strength }) => `${plain(name)}=${plain(strength)}`).sort(),
  ].join('|');
