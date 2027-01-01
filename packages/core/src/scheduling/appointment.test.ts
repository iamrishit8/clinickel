import { describe, expect, it } from 'vitest';
import {
  appointmentProblem,
  checkChange,
  checkSlot,
  lastBookableDate,
  momentInIndia,
  openSlots,
  type Taken,
} from './appointment.ts';
import type { DoctorSchedule, Holiday } from './schedule.ts';

const place = { branchId: 'b', staffId: 'd' };
// 2027-01-04 is a Monday.
const date = '2027-01-04';
const schedules: DoctorSchedule[] = [
  {
    ...place,
    sessions: [
      { day: 1, starts: '10:00', ends: '11:00', slotMinutes: 15, walkInQuota: 1, onlineQuota: 2 },
    ],
  },
];
const holiday: Holiday = {
  id: 'h',
  branchId: null,
  staffId: null,
  from: date,
  to: date,
  reason: 'Leave',
};
const before = { date: '2027-01-01', time: '09:00' };
const desk = (time: string): Taken => ({ time, channel: 'phone' });
const free = (taken: Taken[], now = before, holidays: Holiday[] = []) =>
  openSlots(schedules, holidays, { ...place, date }, taken, now).sessions.flatMap(
    (one) => one.free,
  );

describe('open slots', () => {
  it('offers what is not taken and not past', () => {
    expect(free([])).toEqual(['10:00', '10:15', '10:30', '10:45']);
    expect(free([desk('10:15')], { date, time: '10:20' })).toEqual(['10:30', '10:45']);
  });

  it('holds the walk-in places back', () => {
    expect(free([desk('10:00'), desk('10:15'), desk('10:30')])).toEqual([]);
  });

  it('offers nothing on a holiday', () => {
    expect(free([], before, [holiday])).toEqual([]);
  });
});

describe('booking', () => {
  const open = openSlots(schedules, [], { ...place, date }, [desk('10:00')], before);

  it('takes a free slot only', () => {
    expect(() => checkSlot(open, { date, time: '10:15' }, before)).not.toThrow();
    for (const time of ['10:00', '10:05', '11:00']) {
      expect(() => checkSlot(open, { date, time }, before)).toThrow('no longer free');
    }
  });

  it('refuses the past and the far future', () => {
    expect(() => checkSlot(open, { date, time: '10:15' }, { date, time: '10:16' })).toThrow(
      'passed',
    );
    expect(() => checkSlot(open, { date: '2028-01-03', time: '10:15' }, before)).toThrow('too far');
    expect(lastBookableDate('2027-01-01')).toBe('2027-06-30');
  });
});

describe('an appointment that can no longer be kept', () => {
  const appointment = { ...place, date, time: '10:15' };

  it('says why', () => {
    expect(appointmentProblem(schedules, [], appointment, [])).toBeUndefined();
    expect(appointmentProblem(schedules, [holiday], appointment, [])).toBe('holiday');
    expect(appointmentProblem([], [], appointment, [])).toBe('no_slot');
    expect(appointmentProblem(schedules, [], appointment, [{ time: '10:15' }])).toBe('clash');
  });
});

describe('changes', () => {
  const booked = { date, time: '10:15', status: 'booked' } as const;
  const after = { date, time: '10:16' };

  it('records a no-show only once the time has come, and takes it back', () => {
    expect(() => checkChange('no_show', booked, before)).toThrow('not due');
    expect(() => checkChange('no_show', booked, after)).not.toThrow();
    expect(() =>
      checkChange('undo_no_show', { ...booked, status: 'no_show' }, after),
    ).not.toThrow();
  });

  it('moves and cancels only what is booked', () => {
    for (const change of ['move', 'cancel', 'no_show'] as const) {
      expect(() => checkChange(change, { ...booked, status: 'cancelled' }, after)).toThrow(
        'changed',
      );
    }
    expect(() => checkChange('cancel', booked, { date: '2027-01-05', time: '00:00' })).toThrow(
      'passed',
    );
  });

  it('reads the time in India', () => {
    expect(momentInIndia(new Date('2026-12-31T18:30:00Z'))).toEqual({
      date: '2027-01-01',
      time: '00:00',
    });
  });
});
