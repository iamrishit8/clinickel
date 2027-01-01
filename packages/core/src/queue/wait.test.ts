import { describe, expect, it } from 'vitest';
import { consultationMinutes, estimateWaits, paceFrom } from './wait.ts';

const at = (time: string) => new Date(`2027-01-04T${time}:00+05:30`);
const seen = (arrived: string, called: string | null, done: string | null) => ({
  checkedInAt: at(arrived),
  consultingAt: called ? at(called) : null,
  doneAt: done ? at(done) : null,
});

describe('how long consultations take', () => {
  it('counts the hand-over to someone already waiting, latest first', () => {
    expect(
      consultationMinutes([seen('09:00', '09:00', '09:06'), seen('09:01', '09:08', '09:18')]),
    ).toEqual([10, 8]);
  });

  it('leaves out time with nobody to call, and breaks', () => {
    expect(
      consultationMinutes([
        seen('09:00', '09:00', '09:06'),
        // Arrived after the one before had finished.
        seen('09:09', '09:10', '09:15'),
        // Was waiting, but the doctor stopped for an hour.
        seen('09:11', '10:15', '10:20'),
      ]),
    ).toEqual([5, 5, 6]);
  });

  it('leaves out mistaken taps, forgotten steps and the unfinished', () => {
    expect(
      consultationMinutes([
        seen('09:00', '09:00', '09:00'),
        seen('09:00', '09:20', '11:00'),
        seen('09:00', '11:01', null),
        seen('09:00', null, null),
      ]),
    ).toEqual([]);
  });
});

describe('a doctor’s pace', () => {
  it('needs five consultations', () => {
    expect(paceFrom([8, 8], [8, 8])).toBeNull();
    expect(paceFrom([4, 6, 8, 10, 12], [])).toEqual({ quick: 6, slow: 10 });
  });

  it('is today’s alone once today says enough', () => {
    expect(paceFrom([5, 5, 5, 5, 5], [30, 30, 30])).toEqual({ quick: 5, slow: 5 });
    expect(paceFrom([5, 5], [20, 20, 20])).toEqual({ quick: 5, slow: 20 });
  });
});

describe('the wait', () => {
  const pace = { quick: 6, slow: 11 };
  const entry = (id: string, status: 'waiting' | 'consulting' | 'done', times = {}) => ({
    id,
    status,
    checkedInAt: at('09:00'),
    consultingAt: null,
    doneAt: null,
    ...times,
  });
  const day = [
    entry('a', 'consulting', { consultingAt: at('09:30') }),
    entry('b', 'waiting'),
    entry('c', 'waiting'),
  ];
  const turns = new Map([
    ['b', 1],
    ['c', 2],
  ]);
  const waits = (now: string, entries = day, given: typeof pace | null = pace) =>
    Object.fromEntries(estimateWaits(entries, turns, given, at(now)));

  it('is what is left of this consultation and one for each person ahead', () => {
    expect(waits('09:32')).toEqual({
      b: { state: 'expected', from: 0, to: 10 },
      c: { state: 'expected', from: 10, to: 20 },
    });
  });

  it('stays a range when a consultation runs over', () => {
    expect(waits('09:50')['b']).toEqual({ state: 'expected', from: 0, to: 5 });
  });

  it('is not given before the doctor starts, after a long stop, or without a pace', () => {
    const state = (wait: object) => ({ b: wait, c: wait });
    expect(waits('09:00', day.slice(1))).toEqual(state({ state: 'not_started' }));
    expect(waits('10:31')).toEqual(state({ state: 'paused' }));
    const stopped = [entry('a', 'done', { doneAt: at('09:30') }), ...day.slice(1)];
    expect(waits('10:01', stopped)).toEqual(state({ state: 'paused' }));
    expect(waits('09:40', stopped)['b']).toMatchObject({ state: 'expected' });
    expect(waits('09:32', day, null)).toEqual(state({ state: 'unknown' }));
  });
});
