/**
 * Invented people for the demo clinic. No Indian mobile number starts with 5,
 * so these phone numbers can never reach anyone.
 */
import type { Sex, StaffRole } from '@clinickel/core';

export const demoPhone = (serial: number) => `+91555000${String(serial).padStart(4, '0')}`;

export const DEMO_STAFF: readonly (readonly [string, StaffRole, string?])[] = [
  ['Dr. Meera Kulkarni', 'owner', 'DEMO-MMC-0001'],
  ['Dr. Arjun Deshpande', 'doctor', 'DEMO-MMC-0002'],
  ['Dr. Farida Shaikh', 'doctor', 'DEMO-MMC-0003'],
  ['Sunita Jadhav', 'receptionist'],
  ['Rahul Pawar', 'receptionist'],
  ['Imran Sayyed', 'pharmacist'],
  ['Kavita More', 'lab'],
  ['Nitin Joshi', 'accountant'],
];

type Member = readonly [name: string, sex: Sex, dateOfBirth: string | null];

interface Household {
  language: 'en' | 'hi' | 'mr';
  members: readonly Member[];
}

/** Each household shares one phone number, as many families do. */
export const DEMO_HOUSEHOLDS: readonly Household[] = [
  {
    language: 'mr',
    members: [
      ['Ganesh Shinde', 'male', '1979-03-14'],
      ['Anita Shinde', 'female', '1983-11-02'],
      ['Aarav Shinde', 'male', '2014-06-21'],
      ['Ira Shinde', 'female', '2025-08-09'],
      ['Shantabai Shinde', 'female', '1946-01-01'],
    ],
  },
  {
    language: 'hi',
    members: [
      ['Ramesh Gupta', 'male', '1961-07-30'],
      ['Kamla Gupta', 'female', '1965-04-18'],
    ],
  },
  {
    language: 'en',
    members: [
      ['Joseph Fernandes', 'male', '1952-12-05'],
      ['Maria Fernandes', 'female', '1956-02-27'],
    ],
  },
  {
    language: 'hi',
    members: [
      ['Salma Ansari', 'female', '1990-09-12'],
      ['Zoya Ansari', 'female', '2019-01-25'],
      ['Ayaan Ansari', 'male', '2022-10-03'],
    ],
  },
  {
    language: 'mr',
    members: [
      ['Vitthal Bhosale', 'male', '1943-05-20'],
      ['Prakash Bhosale', 'male', '1972-08-16'],
      ['Sneha Bhosale', 'female', '2004-03-08'],
    ],
  },
  {
    language: 'en',
    members: [['Priya Nair', 'female', '1996-05-11']],
  },
  {
    language: 'hi',
    members: [
      ['Harpreet Singh', 'male', '1987-10-29'],
      ['Simran Kaur', 'female', '1989-06-17'],
      ['Gurleen Kaur', 'female', '2017-12-22'],
    ],
  },
  {
    language: 'mr',
    members: [
      ['Sangeeta Gaikwad', 'female', '1975-02-03'],
      // Age not known, which is common for walk-ins.
      ['Baban Gaikwad', 'male', null],
    ],
  },
  {
    language: 'en',
    members: [
      ['Anirban Chatterjee', 'male', '1968-11-19'],
      ['Moushumi Chatterjee', 'female', '1971-07-07'],
    ],
  },
  {
    language: 'hi',
    members: [['Deepak Yadav', 'male', '2001-01-30']],
  },
  {
    language: 'en',
    members: [['Kiran Rao', 'other', '1993-04-04']],
  },
  {
    language: 'mr',
    members: [
      ['Pooja Kale', 'female', '1998-09-23'],
      ['Vihaan Kale', 'male', '2026-09-15'],
    ],
  },
];

/** Invented, but with a true check character, so that the app accepts it. */
export const DEMO_GSTIN = '27AAAAA0000A1Z2';

/** Name, kind, price in rupees, GST percent (null: exempt), SAC code. */
export const DEMO_SERVICES = [
  ['Dressing', 'procedure', 150, null, '999312'],
  ['Nebulisation', 'procedure', 200, null, '999312'],
  ['ECG', 'test', 300, null, '999316'],
  ['Injection charge', 'procedure', 100, null, '999312'],
  ['Random blood sugar (finger prick)', 'test', 80, null, '999316'],
  ['Cosmetic skin peel', 'procedure', 1500, 5, '999722'],
  ['Copy of records', 'other', 118, 18, '998599'],
] as const;
