/** Invented histories for the demo patients. Nothing here is medical advice. */
import type { CertificateContent, PrescriptionLine } from '@clinickel/core';

/** `DEMO_HOUSEHOLDS` household and member. */
export type Who = readonly [household: number, member: number];

export const DEMO_FACTS: readonly {
  who: Who;
  kind: 'allergy' | 'condition' | 'medicine' | 'no_known_allergies';
  name: string | null;
  note?: string;
}[] = [
  { who: [1, 0], kind: 'allergy', name: 'Penicillin', note: 'Swelling of the lips (demo)' },
  { who: [1, 0], kind: 'condition', name: 'Type 2 diabetes', note: 'Since 2016' },
  { who: [1, 0], kind: 'condition', name: 'High blood pressure' },
  { who: [1, 0], kind: 'medicine', name: 'Metformin 500 mg', note: 'Twice a day' },
  { who: [1, 1], kind: 'condition', name: 'Hypothyroidism' },
  { who: [2, 0], kind: 'condition', name: 'High blood pressure' },
  { who: [2, 0], kind: 'medicine', name: 'Amlodipine 5 mg', note: 'Once a day' },
  { who: [0, 1], kind: 'allergy', name: 'Paracetamol', note: 'Rash (demo, to try the warning)' },
  { who: [0, 0], kind: 'no_known_allergies', name: null },
  { who: [3, 0], kind: 'condition', name: 'Asthma', note: 'Since childhood' },
];

const line = (
  brand: string,
  salt: string,
  strength: string,
  frequency: string,
  days: number,
): Omit<PrescriptionLine, 'id'> => ({
  brand,
  salts: [{ name: salt, strength }],
  form: 'tablet',
  dose: '1',
  frequency,
  food: 'after_food',
  duration: { count: days, unit: 'days' },
  instructions: '',
});

// Brands of the demonstration catalogue, so that a page read in the demo clinic shows the habit hint.
const DIABETES = line('Glycomet-D', 'Metformin', '500 mg', '1-0-1', 30);
const PRESSURE = line('Amlocor', 'Amlodipine', '5 mg', '1-0-0', 30);
const FEVER = line('Febrinil', 'Paracetamol', '650 mg', '1-0-1', 3);
const COLD = line('Cetzen', 'Cetirizine', '10 mg', '0-0-1', 5);

export const DEMO_MEDICINES = { DIABETES, PRESSURE, FEVER, COLD };

/** Readings as `[systolic, diastolic, weight]`, where taken. */
export const DEMO_VISITS: readonly {
  who: Who;
  /** Index in `DEMO_STAFF`. */
  doctor: number;
  daysAgo: number;
  complaints: string;
  examination: string;
  diagnosis: string;
  plan: string;
  items: readonly Omit<PrescriptionLine, 'id'>[];
  advice: string;
  readings?: readonly [number, number, number];
}[] = [
  ...(
    [
      [120, 156, 98, 78],
      [90, 150, 94, 77],
      [60, 146, 92, 76],
      [30, 138, 88, 75],
      [7, 134, 86, 74],
    ] as const
  ).map(([daysAgo, systolic, diastolic, weight]) => ({
    who: [1, 0] as const,
    doctor: 0,
    daysAgo,
    complaints: 'Monthly check for sugar and pressure',
    examination: 'Feet checked. No swelling.',
    diagnosis: 'Type 2 diabetes with high blood pressure',
    plan: 'Fasting sugar before the next visit.',
    items: [DIABETES, PRESSURE],
    advice: 'Walk 30 minutes a day. Less salt and sugar.',
    readings: [systolic, diastolic, weight] as const,
  })),
  ...(
    [
      [75, 148, 94, 66],
      [45, 142, 90, 65],
      [14, 136, 86, 64],
    ] as const
  ).map(([daysAgo, systolic, diastolic, weight]) => ({
    who: [2, 0] as const,
    doctor: 1,
    daysAgo,
    complaints: 'Pressure review',
    examination: 'Heart sounds normal.',
    diagnosis: 'High blood pressure',
    plan: 'Review in a month.',
    items: [PRESSURE],
    advice: 'Less salt.',
    readings: [systolic, diastolic, weight] as const,
  })),
  {
    who: [0, 0],
    doctor: 1,
    daysAgo: 21,
    complaints: 'Fever and sore throat for two days',
    examination: 'Throat red. Chest clear.',
    diagnosis: 'Viral upper respiratory infection',
    plan: 'Return if fever lasts three more days.',
    items: [FEVER, COLD],
    advice: 'Warm fluids and rest.',
    readings: [124, 80, 72],
  },
  {
    who: [6, 0],
    doctor: 2,
    daysAgo: 10,
    complaints: 'Sneezing and blocked nose',
    examination: 'Nasal lining swollen.',
    diagnosis: 'Allergic rhinitis',
    plan: 'Avoid dust.',
    items: [COLD],
    advice: 'Steam at night.',
  },
  {
    who: [3, 0],
    doctor: 0,
    daysAgo: 35,
    complaints: 'Wheeze at night',
    examination: 'Wheeze on both sides.',
    diagnosis: 'Asthma flare',
    plan: 'Inhaler technique checked.',
    items: [COLD],
    advice: 'Keep the inhaler close.',
    readings: [118, 76, 58],
  },
];

/** Children's readings as `[months old, kg, cm, head cm]`, for the growth charts. */
export const DEMO_GROWTH: readonly {
  who: Who;
  readings: readonly (readonly [number, number, number, number])[];
}[] = [
  {
    who: [0, 3],
    readings: [
      [0, 3.1, 49, 34],
      [2, 4.9, 57, 38],
      [4, 6.2, 62, 40.5],
      [6, 7.1, 65.5, 42],
      [9, 8.1, 70, 43.5],
      [12, 8.9, 74, 45],
      [16, 9.8, 78.5, 46],
    ],
  },
  {
    who: [11, 1],
    readings: [
      [0, 3.3, 50, 34.5],
      [1, 4.4, 54, 37],
      [2, 5.5, 58, 39],
      [3, 6.3, 61, 40.5],
    ],
  },
];

export const DEMO_CERTIFICATES = (
  day: (daysFromNow: number) => string,
): readonly {
  who: Who;
  doctor: number;
  daysAgo: number;
  content: CertificateContent;
  cancelled?: string;
}[] => [
  {
    who: [0, 0],
    doctor: 1,
    daysAgo: 21,
    content: {
      kind: 'medical',
      illness: 'Viral fever',
      restFrom: day(-21),
      restTo: day(-19),
      remarks: '',
    },
  },
  {
    who: [4, 2],
    doctor: 0,
    daysAgo: 5,
    content: {
      kind: 'fitness',
      purpose: 'Joining a new job',
      fitFrom: day(-5),
      findings: 'Nothing abnormal found',
      remarks: '',
    },
  },
  {
    who: [1, 0],
    doctor: 0,
    daysAgo: 7,
    content: {
      kind: 'referral',
      to: 'Eye specialist',
      urgent: false,
      reason: 'Yearly diabetic eye check',
      history: 'Diabetes since 2016',
      remarks: '',
    },
  },
  {
    who: [6, 0],
    doctor: 2,
    daysAgo: 10,
    content: {
      kind: 'medical',
      illness: 'Allergic rhinitis',
      restFrom: day(-10),
      restTo: day(-9),
      remarks: '',
    },
    cancelled: 'Wrong dates entered',
  },
];
