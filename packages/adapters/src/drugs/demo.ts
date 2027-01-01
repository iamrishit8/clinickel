/**
 * The demonstration medicine database: real salt names under invented brand names, so that
 * nothing here is mistaken for a product. Not checked by anyone qualified; never for treatment.
 */
import { demoSafety } from './demo-safety.ts';
import type { DrugCatalogue, DrugEntry } from './drugs.ts';

/** Brand (or none), what is in it, form, and each strength it comes in, salts joined by `+`. */
type Line = readonly [string | null, string, DrugEntry['form'], ...string[]];

const LINES: readonly Line[] = [
  [null, 'Paracetamol', 'tablet', '500 mg', '650 mg'],
  ['Febrinil', 'Paracetamol', 'tablet', '500 mg', '650 mg'],
  ['Febrinil', 'Paracetamol', 'syrup', '120 mg/5 ml', '250 mg/5 ml'],
  ['Febrinil', 'Paracetamol', 'drops', '100 mg/ml'],
  ['Ibunova', 'Ibuprofen', 'tablet', '200 mg', '400 mg'],
  ['Ibunova Plus', 'Ibuprofen+Paracetamol', 'tablet', '400 mg+325 mg'],
  ['Diclorel', 'Diclofenac', 'tablet', '50 mg'],
  ['Diclorel', 'Diclofenac', 'gel', '1%'],
  ['Acelona', 'Aceclofenac+Paracetamol', 'tablet', '100 mg+325 mg'],
  [null, 'Aspirin', 'tablet', '75 mg', '150 mg'],
  ['Tramsure', 'Tramadol', 'capsule', '50 mg'],
  ['Moxilin', 'Amoxicillin', 'capsule', '250 mg', '500 mg'],
  ['Moxilin', 'Amoxicillin', 'suspension', '125 mg/5 ml'],
  ['Moxilin CV', 'Amoxicillin+Clavulanic acid', 'tablet', '500 mg+125 mg', '875 mg+125 mg'],
  ['Azivant', 'Azithromycin', 'tablet', '250 mg', '500 mg'],
  ['Azivant', 'Azithromycin', 'suspension', '200 mg/5 ml'],
  ['Cefolane', 'Cefixime', 'tablet', '200 mg'],
  ['Cefurex', 'Cefuroxime', 'tablet', '500 mg'],
  ['Ciprovel', 'Ciprofloxacin', 'tablet', '500 mg'],
  ['Levoquil', 'Levofloxacin', 'tablet', '500 mg'],
  ['Doxyrel', 'Doxycycline', 'capsule', '100 mg'],
  ['Metrona', 'Metronidazole', 'tablet', '400 mg'],
  ['Nitrofur', 'Nitrofurantoin', 'capsule', '100 mg'],
  ['Flucona', 'Fluconazole', 'tablet', '150 mg'],
  ['Acivor', 'Aciclovir', 'tablet', '400 mg'],
  ['Albenza-D', 'Albendazole', 'tablet', '400 mg'],
  ['Cetzen', 'Cetirizine', 'tablet', '10 mg'],
  ['Cetzen', 'Cetirizine', 'syrup', '5 mg/5 ml'],
  ['Levzen', 'Levocetirizine', 'tablet', '5 mg'],
  ['Levzen-M', 'Levocetirizine+Montelukast', 'tablet', '5 mg+10 mg'],
  ['Fexora', 'Fexofenadine', 'tablet', '120 mg', '180 mg'],
  ['Montair-D', 'Montelukast', 'tablet', '10 mg'],
  ['Asthavent', 'Salbutamol', 'inhaler', '100 mcg/puff'],
  ['Budecort-D', 'Budesonide', 'inhaler', '200 mcg/puff'],
  ['Formovent', 'Formoterol+Budesonide', 'inhaler', '6 mcg+200 mcg'],
  ['Nasoclear-D', 'Xylometazoline', 'nasal_spray', '0.1%'],
  ['Flutinase', 'Fluticasone', 'nasal_spray', '50 mcg/spray'],
  ['Cofrel', 'Dextromethorphan+Chlorpheniramine', 'syrup', '10 mg/5 ml+2 mg/5 ml'],
  ['Mucolyte', 'Ambroxol', 'syrup', '30 mg/5 ml'],
  ['Pantovia', 'Pantoprazole', 'tablet', '40 mg'],
  ['Pantovia-DSR', 'Pantoprazole+Domperidone', 'capsule', '40 mg+30 mg'],
  ['Omezol', 'Omeprazole', 'capsule', '20 mg'],
  ['Rabemax', 'Rabeprazole', 'tablet', '20 mg'],
  ['Domperin', 'Domperidone', 'tablet', '10 mg'],
  ['Ondem-D', 'Ondansetron', 'tablet', '4 mg'],
  ['Antispas', 'Dicyclomine', 'tablet', '20 mg'],
  ['Laxolac', 'Lactulose', 'solution', '10 g/15 ml'],
  [null, 'Oral rehydration salts', 'powder', '20.5 g'],
  ['Zincold', 'Zinc', 'syrup', '20 mg/5 ml'],
  ['Glycomet-D', 'Metformin', 'tablet', '500 mg', '850 mg', '1000 mg'],
  ['Glimisure', 'Glimepiride', 'tablet', '1 mg', '2 mg'],
  ['Glimisure-M', 'Glimepiride+Metformin', 'tablet', '1 mg+500 mg', '2 mg+500 mg'],
  ['Sitaglo', 'Sitagliptin', 'tablet', '50 mg', '100 mg'],
  ['Dapaglo', 'Dapagliflozin', 'tablet', '5 mg', '10 mg'],
  ['Insugen-D', 'Human insulin', 'injection', '40 IU/ml'],
  ['Amlocor', 'Amlodipine', 'tablet', '2.5 mg', '5 mg', '10 mg'],
  ['Telmivas', 'Telmisartan', 'tablet', '20 mg', '40 mg', '80 mg'],
  ['Telmivas-H', 'Telmisartan+Hydrochlorothiazide', 'tablet', '40 mg+12.5 mg'],
  ['Losacor', 'Losartan', 'tablet', '50 mg'],
  ['Enapril-D', 'Enalapril', 'tablet', '5 mg'],
  ['Metocor', 'Metoprolol', 'tablet', '25 mg', '50 mg'],
  ['Atorlip', 'Atorvastatin', 'tablet', '10 mg', '20 mg', '40 mg'],
  ['Rosulip', 'Rosuvastatin', 'tablet', '5 mg', '10 mg'],
  ['Clopivas', 'Clopidogrel', 'tablet', '75 mg'],
  ['Thyrosure', 'Levothyroxine', 'tablet', '25 mcg', '50 mcg', '100 mcg'],
  ['Wysol-D', 'Prednisolone', 'tablet', '5 mg', '10 mg'],
  ['Calcirol-D', 'Calcium carbonate+Cholecalciferol', 'tablet', '500 mg+250 IU'],
  ['Deksun', 'Cholecalciferol', 'capsule', '60000 IU'],
  ['Ferosel', 'Ferrous ascorbate+Folic acid', 'tablet', '100 mg+1.5 mg'],
  [null, 'Folic acid', 'tablet', '5 mg'],
  ['Neurovit', 'Methylcobalamin', 'tablet', '500 mcg'],
  ['Clotrim-D', 'Clotrimazole', 'cream', '1%'],
  ['Mupiderm', 'Mupirocin', 'ointment', '2%'],
  ['Permisol', 'Permethrin', 'lotion', '5%'],
  ['Moxidrop', 'Moxifloxacin', 'drops', '0.5%'],
  ['Alprax-D', 'Alprazolam', 'tablet', '0.25 mg', '0.5 mg'],
  ['Escital-D', 'Escitalopram', 'tablet', '10 mg'],
];

const entries = (): DrugEntry[] =>
  LINES.flatMap(([brand, names, form, ...strengths]) =>
    strengths.map((strength) => {
      const amounts = strength.split('+');
      return {
        id: `demo:${brand ?? ''}:${names}:${form}:${strength}`,
        brand,
        form,
        salts: names.split('+').map((name, i) => ({ name, strength: amounts[i] ?? '' })),
      };
    }),
  );

/** `updatedOn` is today unless given, so that the demonstration never reads as out of date. */
export function createDemoDrugCatalogue({ updatedOn }: { updatedOn?: string } = {}): DrugCatalogue {
  const medicines = entries();
  const salts = [...new Set(medicines.flatMap((one) => one.salts.map((salt) => salt.name)))];
  return {
    name: 'Demonstration data',
    demonstration: true,
    medicines: () => Promise.resolve(medicines),
    safety: () =>
      Promise.resolve(demoSafety(salts, updatedOn ?? new Date().toISOString().slice(0, 10))),
  };
}
