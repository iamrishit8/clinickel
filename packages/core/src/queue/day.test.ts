import type { Appointment, QueueEntry } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { doctorSummary } from './day.ts';

const entry = (number: number, status: QueueEntry['status'], more: Partial<QueueEntry> = {}) =>
  ({ staffId: 'a', number, status, priority: 'none', turn: null, ...more }) as QueueEntry;
const booked = (staffId: string, time: string) => ({ staffId, time }) as Appointment;

describe('one doctor’s day', () => {
  it('counts only that doctor, and finds who is in and who is next by turn', () => {
    const day = doctorSummary(
      'a',
      [
        entry(1, 'done'),
        entry(2, 'consulting'),
        entry(3, 'waiting', { turn: 2, priority: 'elderly' }),
        entry(4, 'vitals', { turn: 1, priority: 'emergency' }),
        entry(5, 'left', { priority: 'emergency' }),
        entry(1, 'waiting', { staffId: 'b', turn: 1 }),
      ],
      [booked('a', '12:00'), booked('b', '09:00'), booked('a', '10:15')],
    );
    expect(day.withDoctor?.number).toBe(2);
    expect(day.next?.number).toBe(4);
    expect(day).toMatchObject({ waiting: 2, emergencies: 1, elderly: 1, seen: 1, left: 1 });
    expect(day.notArrived.map((one) => one.time)).toEqual(['10:15', '12:00']);
  });

  it('has nobody in or next on an empty day', () => {
    expect(doctorSummary('a', [], [])).toMatchObject({ withDoctor: null, next: null, waiting: 0 });
  });
});
