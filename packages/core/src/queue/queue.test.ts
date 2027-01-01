import { describe, expect, it } from 'vitest';
import { checkMove, nextToken, QUEUE_MOVES, QUEUE_STATUSES, timesAfter } from './queue.ts';

const at = (minute: number) => new Date(Date.UTC(2027, 0, 4, 4, minute));
const none = { vitalsAt: null, consultingAt: null, doneAt: null };

describe('tokens', () => {
  it('starts at one and follows the highest given', () => {
    expect(nextToken([], 0)).toBe(1);
    expect(nextToken([3, 1, 2], 0)).toBe(4);
  });

  it('never repeats a number a device has seen but this database has lost', () => {
    expect(nextToken([1, 2], 7)).toBe(8);
    expect(nextToken([1, 2, 3], 2)).toBe(4);
  });
});

describe('moving through the queue', () => {
  it('allows the usual day and skipping vitals', () => {
    for (const [from, to] of [
      ['waiting', 'vitals'],
      ['vitals', 'ready'],
      ['ready', 'consulting'],
      ['consulting', 'done'],
      ['waiting', 'consulting'],
    ] as const) {
      expect(() => checkMove(from, to)).not.toThrow();
    }
  });

  it('refuses every other step', () => {
    for (const from of QUEUE_STATUSES) {
      for (const to of QUEUE_STATUSES) {
        if (!QUEUE_MOVES[from].includes(to)) expect(() => checkMove(from, to)).toThrow();
      }
    }
  });

  it('records when the consultation began and ended', () => {
    const consulting = timesAfter('ready', 'consulting', at(10), { ...none, vitalsAt: at(1) });
    const done = timesAfter('consulting', 'done', at(18), consulting);
    expect(done).toEqual({ vitalsAt: at(1), consultingAt: at(10), doneAt: at(18) });
    // Closed by mistake: reopened, the start still stands.
    expect(timesAfter('done', 'consulting', at(19), done)).toEqual({ ...done, doneAt: null });
    expect(timesAfter('consulting', 'ready', at(20), consulting).consultingAt).toBeNull();
  });
});
