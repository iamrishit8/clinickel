import { describe, expect, it } from 'vitest';
import {
  checkSchedule,
  doctorDay,
  holidayOn,
  placesLeft,
  schedulesInForce,
  sessionProblems,
  slotTimes,
  weekdayOf,
  type Holiday,
  type Session,
} from './schedule.ts';

const session = (changes: Partial<Session> = {}): Session => ({
  day: 1,
  starts: '10:00',
  ends: '11:00',
  slotMinutes: 15,
  walkInQuota: 1,
  onlineQuota: 2,
  ...changes,
});

const holiday = (changes: Partial<Holiday> = {}): Holiday => ({
  id: 'h',
  branchId: null,
  staffId: null,
  from: '2027-01-04',
  to: '2027-01-05',
  reason: 'Closed',
  ...changes,
});

describe('slots', () => {
  it('cuts a session into whole slots only', () => {
    expect(slotTimes(session())).toEqual(['10:00', '10:15', '10:30', '10:45']);
    expect(slotTimes(session({ slotMinutes: 25 }))).toEqual(['10:00', '10:25']);
    expect(slotTimes(session({ ends: '10:10' }))).toEqual([]);
    expect(slotTimes(session({ ends: '09:00' }))).toEqual([]);
    expect(slotTimes(session({ ends: '' }))).toEqual([]);
  });
});

describe('a doctor’s week', () => {
  it('finds what is wrong with each session', () => {
    const problem = (changes: Partial<Session>) => sessionProblems([session(changes)]).get(0);
    expect(problem({})).toBeUndefined();
    expect(problem({ ends: '10:00' })).toBe('order');
    expect(problem({ ends: '10:10' })).toBe('short');
    expect(problem({ walkInQuota: 3, onlineQuota: 2 })).toBe('quota');
    expect(sessionProblems([session(), session({ starts: '10:30' })]).size).toBe(2);
    expect(sessionProblems([session(), session({ starts: '11:00', ends: '12:00' })]).size).toBe(0);
    expect(sessionProblems([session(), session({ day: 2 })]).size).toBe(0);
    expect(sessionProblems([session()], [session()]).get(0)).toBe('elsewhere');
    expect(() => checkSchedule([session({ ends: '09:00' })])).toThrow('Check the doctor’s');
  });
});

describe('a day', () => {
  const where = { date: '2027-01-04', branchId: 'b', staffId: 'd' };
  const schedules = [
    {
      staffId: 'd',
      branchId: 'b',
      sessions: [session({ starts: '17:00', ends: '18:00' }), session(), session({ day: 2 })],
    },
  ];

  it('knows the weekday', () => {
    expect(weekdayOf('2027-01-04')).toBe(1);
    expect(weekdayOf('2027-01-03')).toBe(7);
  });

  it('offers that weekday’s sessions in time order', () => {
    const day = doctorDay(schedules, [], where);
    expect(day.sessions.map((one) => one.starts)).toEqual(['10:00', '17:00']);
    expect(day.sessions[0]?.slots).toHaveLength(4);
    expect(doctorDay(schedules, [], { ...where, branchId: 'other' }).sessions).toEqual([]);
  });

  it('offers nothing on a holiday, for those it covers', () => {
    expect(doctorDay(schedules, [holiday()], where)).toMatchObject({
      holiday: { reason: 'Closed' },
      sessions: [],
    });
    const applies = (changes: Partial<Holiday>, date = where.date) =>
      holidayOn([holiday(changes)], date, 'b', 'd') !== undefined;
    expect(applies({}, '2027-01-05')).toBe(true);
    expect(applies({}, '2027-01-06')).toBe(false);
    expect(applies({}, '2027-01-03')).toBe(false);
    expect(applies({ staffId: 'd', branchId: 'b' })).toBe(true);
    expect(applies({ staffId: 'someone' })).toBe(false);
    expect(applies({ branchId: 'elsewhere' })).toBe(false);
  });
});

describe('weeks in force', () => {
  it('drops a closed branch, and one the doctor has left', () => {
    const week = (branchId: string) => ({ staffId: 'd', branchId });
    const branches = [
      { id: 'a', active: true },
      { id: 'b', active: true },
      { id: 'c', active: false },
    ];
    const kept = (mine: 'all' | string[]) =>
      schedulesInForce(
        [week('a'), week('b'), week('c')],
        [{ id: 'd', branches: mine }],
        branches,
      ).map((one) => one.branchId);
    expect(kept('all')).toEqual(['a', 'b']);
    expect(kept(['b', 'c'])).toEqual(['b']);
  });
});

describe('quotas', () => {
  it('keeps walk-in places back and limits online booking', () => {
    // Four slots, one for walk-ins, at most two online.
    expect(placesLeft(session(), { online: 0, desk: 0 })).toEqual({ desk: 3, online: 2 });
    expect(placesLeft(session(), { online: 2, desk: 0 })).toEqual({ desk: 1, online: 0 });
    expect(placesLeft(session(), { online: 0, desk: 2 })).toEqual({ desk: 1, online: 1 });
    // A session shortened after booking is over-full, never negative.
    expect(placesLeft(session(), { online: 3, desk: 3 })).toEqual({ desk: 0, online: 0 });
  });
});
