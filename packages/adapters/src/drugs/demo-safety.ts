/**
 * Safety facts for the demonstration medicines: a handful of well known ones, to exercise the
 * checks. Far from complete and checked by nobody qualified; never for treatment.
 */
import type { DrugSafetyData } from './drugs.ts';

const CLASSES: DrugSafetyData['classes'] = [
  {
    name: 'NSAID',
    aliases: ['NSAIDs', 'pain killers'],
    duplicates: true,
    allergyGroup: true,
  },
  {
    name: 'Penicillin',
    aliases: ['Penicillins', 'Penicillin group'],
    duplicates: true,
    allergyGroup: true,
  },
  { name: 'Cephalosporin', aliases: ['Cephalosporins'], duplicates: true, allergyGroup: true },
  { name: 'Quinolone', aliases: ['Quinolones'], duplicates: true, allergyGroup: true },
  { name: 'Macrolide', aliases: ['Macrolides'], allergyGroup: true },
  { name: 'Antihistamine', duplicates: true },
  { name: 'Proton pump inhibitor', duplicates: true },
  { name: 'ACE inhibitor', duplicates: true, allergyGroup: true },
  { name: 'Angiotensin receptor blocker', duplicates: true },
  { name: 'Statin', aliases: ['Statins'], duplicates: true },
  { name: 'Sulfonylurea', duplicates: true },
  { name: 'Benzodiazepine', duplicates: true },
];

const CLASSES_OF: Record<string, string[]> = {
  Ibuprofen: ['NSAID'],
  Diclofenac: ['NSAID'],
  Aceclofenac: ['NSAID'],
  Aspirin: ['NSAID'],
  Amoxicillin: ['Penicillin'],
  Cefixime: ['Cephalosporin'],
  Cefuroxime: ['Cephalosporin'],
  Ciprofloxacin: ['Quinolone'],
  Levofloxacin: ['Quinolone'],
  Moxifloxacin: ['Quinolone'],
  Azithromycin: ['Macrolide'],
  Cetirizine: ['Antihistamine'],
  Levocetirizine: ['Antihistamine'],
  Fexofenadine: ['Antihistamine'],
  Chlorpheniramine: ['Antihistamine'],
  Pantoprazole: ['Proton pump inhibitor'],
  Omeprazole: ['Proton pump inhibitor'],
  Rabeprazole: ['Proton pump inhibitor'],
  Enalapril: ['ACE inhibitor'],
  Telmisartan: ['Angiotensin receptor blocker'],
  Losartan: ['Angiotensin receptor blocker'],
  Atorvastatin: ['Statin'],
  Rosuvastatin: ['Statin'],
  Glimepiride: ['Sulfonylurea'],
  Alprazolam: ['Benzodiazepine'],
};

const ALIASES: Record<string, string[]> = {
  Amoxicillin: ['Amoxycillin'],
  Paracetamol: ['Acetaminophen'],
  Aciclovir: ['Acyclovir'],
  Salbutamol: ['Albuterol'],
};

const INTERACTIONS: DrugSafetyData['interactions'] = [
  {
    between: ['Aspirin', 'Clopidogrel'],
    severity: 'moderate',
    note: 'Bleeding is more likely. Often given together on purpose.',
  },
  { between: ['NSAID', 'Clopidogrel'], severity: 'moderate', note: 'Bleeding is more likely.' },
  {
    between: ['NSAID', 'Prednisolone'],
    severity: 'moderate',
    note: 'Stomach bleeding is more likely.',
  },
  {
    between: ['NSAID', 'ACE inhibitor'],
    severity: 'moderate',
    note: 'Blood pressure control and kidney function can worsen.',
  },
  {
    between: ['NSAID', 'Angiotensin receptor blocker'],
    severity: 'moderate',
    note: 'Blood pressure control and kidney function can worsen.',
  },
  {
    between: ['ACE inhibitor', 'Angiotensin receptor blocker'],
    severity: 'severe',
    note: 'Risk of high potassium, low pressure and kidney injury.',
  },
  {
    between: ['Tramadol', 'Escitalopram'],
    severity: 'severe',
    note: 'Risk of serotonin syndrome and fits.',
  },
  {
    between: ['Tramadol', 'Benzodiazepine'],
    severity: 'severe',
    note: 'Deep sleepiness and slow breathing.',
  },
  {
    between: ['Azithromycin', 'Escitalopram'],
    severity: 'moderate',
    note: 'Both can disturb heart rhythm.',
  },
  {
    between: ['Domperidone', 'Azithromycin'],
    severity: 'severe',
    note: 'Risk of a dangerous heart rhythm.',
  },
  {
    between: ['Domperidone', 'Fluconazole'],
    severity: 'severe',
    note: 'Risk of a dangerous heart rhythm.',
  },
  {
    between: ['Clopidogrel', 'Omeprazole'],
    severity: 'moderate',
    note: 'Clopidogrel may work less well.',
  },
  {
    between: ['Levothyroxine', 'Calcium carbonate'],
    severity: 'minor',
    note: 'Take four hours apart.',
  },
  {
    between: ['Quinolone', 'Prednisolone'],
    severity: 'moderate',
    note: 'Tendon injury is more likely.',
  },
];

export const demoSafety = (salts: readonly string[], updatedOn: string): DrugSafetyData => ({
  updatedOn,
  salts: salts.map((name) => ({
    name,
    ...(ALIASES[name] && { aliases: ALIASES[name] }),
    classes: CLASSES_OF[name] ?? [],
  })),
  classes: CLASSES,
  interactions: INTERACTIONS,
  crossAllergies: [
    {
      allergy: 'Penicillin',
      takes: 'Cephalosporin',
      severity: 'moderate',
      note: 'A few people allergic to penicillin also react to cephalosporins.',
    },
  ],
});
