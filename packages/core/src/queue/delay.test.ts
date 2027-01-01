import { describe, expect, it } from 'vitest';
import {
  delayMessageExpiry,
  delayText,
  inSession,
  seemsLate,
  sessionsToTell,
  tellsTokens,
} from './delay.ts';

const morning = { starts: '09:00', ends: '13:00' };
const evening = { starts: '17:00', ends: '20:00' };
const day = [evening, morning];

describe('which sessions can be told about', () => {
  it('lists those not long over, earliest first', () => {
    expect(sessionsToTell(day, '08:00')).toEqual([morning, evening]);
    expect(sessionsToTell(day, '14:59')).toEqual([morning, evening]);
    expect(sessionsToTell(day, '15:00')).toEqual([evening]);
    expect(sessionsToTell(day, '22:00')).toEqual([]);
  });

  it('gives token holders to the session going on or next to begin', () => {
    expect(tellsTokens(day, morning, '08:00')).toBe(true);
    expect(tellsTokens(day, evening, '08:00')).toBe(false);
    expect(tellsTokens(day, evening, '13:30')).toBe(true);
    // The only one left, though over: its people are still waiting.
    expect(tellsTokens([morning], morning, '13:30')).toBe(true);
  });

  it('takes a booking from its start up to its end', () => {
    expect(inSession('09:00', morning)).toBe(true);
    expect(inSession('13:00', morning)).toBe(false);
  });
});

describe('when a doctor looks late', () => {
  it('needs a quarter of an hour with nobody called', () => {
    expect(seemsLate(morning, '09:14', [])).toBe(false);
    expect(seemsLate(morning, '09:15', [])).toBe(true);
    expect(seemsLate(morning, '09:15', ['08:50'])).toBe(false);
    expect(seemsLate(evening, '17:20', ['10:00'])).toBe(true);
    expect(seemsLate(morning, '13:00', [])).toBe(false);
  });
});

describe('how long a message is tried', () => {
  const now = new Date('2027-01-04T09:00:00+05:30');

  it('lasts until a booked time still ahead', () => {
    expect(delayMessageExpiry('2027-01-04', '11:00', now)).toEqual(
      new Date('2027-01-04T11:00:00+05:30'),
    );
  });

  it('lasts a short while for a time reached, or a token', () => {
    expect(delayMessageExpiry('2027-01-04', '08:30', now)).toEqual(
      new Date('2027-01-04T09:15:00+05:30'),
    );
    expect(delayMessageExpiry('2027-01-04', null, now)).toEqual(
      new Date('2027-01-04T09:30:00+05:30'),
    );
  });
});

describe('the words sent', () => {
  const words = {
    clinic: 'Sunrise Clinic',
    phone: '+912055501000',
    doctor: 'Dr. Rao',
    minutes: 30,
    appointmentTime: '10:15',
    number: null,
  };

  it('says how late, and which booking or token', () => {
    expect(delayText('en', words)).toBe(
      'Sunrise Clinic: Dr. Rao is running about 30 minutes late today. Expect your 10:15 appointment to be later too. Questions: call +912055501000.',
    );
    expect(delayText('en', { ...words, appointmentTime: null, number: 7 })).toContain(
      'your token 7',
    );
    expect(delayText('hi', words)).toContain('30 मिनट देर');
  });

  it('says when the doctor is on time again', () => {
    expect(delayText('en', { ...words, minutes: 0 })).toContain('now on time');
    expect(delayText('hi', { ...words, minutes: 0 })).toContain('अब समय पर');
  });

  it('falls back to English, and leaves out a number that is not known', () => {
    expect(delayText('ta', { ...words, phone: '' })).not.toContain('call');
    expect(delayText('ta', words)).toContain('running about');
  });
});
