import { describe, expect, it } from 'vitest';
import { readForm, typedFrom, type Typed } from './details.ts';

const today = '2026-12-31';
const typed: Typed = {
  fullName: '  Asha Patil ',
  phone: '98765 43210',
  sex: 'female',
  age: '40',
  dateOfBirth: '',
  preferredLanguage: 'mr',
};

describe('the patient form', () => {
  it('turns an age into an estimated date, and lets a date of birth win', () => {
    expect(readForm(typed, today)).toEqual({
      details: {
        fullName: 'Asha Patil',
        phone: '+919876543210',
        sex: 'female',
        preferredLanguage: 'mr',
        dateOfBirth: '1986-12-31',
        dateOfBirthEstimated: true,
      },
    });
    expect(readForm({ ...typed, dateOfBirth: '1980-02-02' }, today)).toMatchObject({
      details: { dateOfBirth: '1980-02-02', dateOfBirthEstimated: false },
    });
  });

  it('keeps an estimated date when the age was not changed', () => {
    const patient = {
      id: '1',
      registeredAt: '2026-01-01T00:00:00.000Z',
      fullName: 'Asha Patil',
      phone: '+919876543210',
      sex: 'female',
      preferredLanguage: 'mr',
      dateOfBirth: '1986-05-05',
      dateOfBirthEstimated: true,
    } as const;
    const form = typedFrom(patient, { preferredLanguage: 'en' }, today);
    expect(form.age).toBe('40');
    expect(readForm(form, today, patient)).toMatchObject({
      details: { dateOfBirth: '1986-05-05' },
    });
  });

  it('names what is wrong', () => {
    const empty = { ...typed, fullName: ' ', phone: '123', sex: '', age: '200' };
    expect(readForm(empty, today)).toEqual({ wrong: ['phone', 'fullName', 'sex', 'age'] });
    expect(readForm({ ...typed, dateOfBirth: '2030-01-01' }, today)).toEqual({
      wrong: ['dateOfBirth'],
    });
  });
});
