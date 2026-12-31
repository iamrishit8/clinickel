import { describe, expect, it } from 'vitest';
import { ageOn, dateOfBirthFromAge, isPlausibleDateOfBirth, todayInIndia } from './age.ts';
import { compareNames, matchPatients, type Identifying } from './matching.ts';

const asha: Identifying = {
  fullName: 'Asha Patil',
  phone: '+915550001000',
  sex: 'female',
  dateOfBirth: '1984-03-12',
  dateOfBirthEstimated: false,
};
const like = (changes: Partial<Identifying>) => matchPatients(asha, { ...asha, ...changes });

describe('names', () => {
  it.each([
    ['Asha Patil', 'asha  patil'],
    ['Mrs. Asha Patil', 'Smt Asha Patil'],
    ['Patil Asha', 'Asha Patil'],
    ['Aasha Patil', 'Asha Patil'],
    ['Vaibhav Gopal', 'Waibhav Gopaal'],
    ['सुनीता पाटील', 'श्रीमती सुनीता पाटील'],
  ])('reads %s and %s as the same', (a, b) => {
    expect(compareNames(a, b)).toBe('same');
  });

  it.each([
    ['Asha Patil', 'Asha'],
    ['Rahul R Sharma', 'Rahul Sharma'],
    ['R Sharma', 'Rahul Sharma'],
    ['Priyanka Joshi', 'Priyanca Joshi'],
  ])('reads %s and %s as similar', (a, b) => {
    expect(compareNames(a, b)).toBe('similar');
  });

  it.each([
    ['Asha Patil', 'Usha Patil Rao'],
    ['Ram Sharma', 'Raj Sharma'],
    ['Sunita Patil', 'Anita Patil'],
    ['Rahul Sharma', 'Rohan Sharma'],
    ['Asha Patil', 'Asha Kulkarni'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(compareNames(a, b)).toBe('different');
  });
});

describe('who may be the same person', () => {
  it('never counts a shared number alone', () => {
    expect(like({ fullName: 'Vikram Patil', sex: 'male' })).toBeUndefined();
    expect(like({ fullName: 'Meena Patil' })).toBeUndefined();
  });

  it('is sure enough to ask when the name and number agree', () => {
    expect(like({})).toBe('likely');
    expect(like({ dateOfBirth: null })).toBe('likely');
    expect(like({ dateOfBirth: '1985-01-01', dateOfBirthEstimated: true })).toBe('likely');
    expect(like({ fullName: 'Asha' })).toBe('likely');
    expect(like({ fullName: 'Asha', dateOfBirth: null })).toBe('possible');
  });

  it('allows for one mistyped part of a date, and no more', () => {
    expect(like({ dateOfBirth: '1984-03-21' })).toBe('likely');
    expect(like({ dateOfBirth: '1956-07-30' })).toBeUndefined();
    expect(like({ dateOfBirth: '2010-01-01', dateOfBirthEstimated: true })).toBeUndefined();
  });

  it('with another number, needs the exact name and date', () => {
    const phone = '+915550009999';
    expect(like({ phone })).toBe('possible');
    expect(like({ phone, dateOfBirth: null })).toBeUndefined();
    expect(like({ phone, fullName: 'Asha' })).toBeUndefined();
  });

  it('keeps a man and a woman apart', () => {
    expect(like({ sex: 'male' })).toBeUndefined();
  });
});

describe('ages', () => {
  it('counts completed years', () => {
    expect(ageOn('2000-06-15', '2026-06-14')).toBe(25);
    expect(ageOn('2000-06-15', '2026-06-15')).toBe(26);
  });

  it('turns an age into a date that gives the age back', () => {
    for (const today of ['2026-12-31', '2028-02-29']) {
      expect(ageOn(dateOfBirthFromAge(34, today), today)).toBe(34);
    }
    expect(dateOfBirthFromAge(1, '2028-02-29')).toBe('2027-02-28');
  });

  it('refuses the future and impossible ages', () => {
    expect(isPlausibleDateOfBirth('2027-01-01', '2026-12-31')).toBe(false);
    expect(isPlausibleDateOfBirth('1890-01-01', '2026-12-31')).toBe(false);
  });

  it('takes the date from India', () => {
    expect(todayInIndia(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
});
