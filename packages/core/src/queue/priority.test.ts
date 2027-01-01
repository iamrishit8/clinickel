import { describe, expect, it } from 'vitest';
import {
  goesAhead,
  lastWentAhead,
  priorityOnArrival,
  turnOrder,
  type Priority,
} from './priority.ts';

const one = (number: number, priority: Priority = 'none') => ({ number, priority });
const numbers = (list: { number: number }[]) => list.map((entry) => entry.number);

describe('priority on arrival', () => {
  it('is given from sixty, and not to someone of unknown age', () => {
    expect(priorityOnArrival('1967-01-04', '2027-01-04')).toBe('elderly');
    expect(priorityOnArrival('1967-01-05', '2027-01-04')).toBe('none');
    expect(priorityOnArrival(null, '2027-01-04')).toBe('none');
  });
});

describe('the order of calling', () => {
  it('is the token order without priority', () => {
    expect(numbers(turnOrder([one(3), one(1), one(2)], false))).toEqual([1, 2, 3]);
  });

  it('puts every emergency first, in the order they came', () => {
    const waiting = [one(1), one(2, 'elderly'), one(3, 'emergency'), one(4, 'emergency')];
    expect(numbers(turnOrder(waiting, false))).toEqual([3, 4, 2, 1]);
  });

  it('never lets two elderly patients go ahead running while others wait', () => {
    const waiting = [one(1), one(2), one(3), one(4, 'elderly'), one(5, 'elderly')];
    expect(numbers(turnOrder(waiting, false))).toEqual([4, 1, 5, 2, 3]);
    expect(numbers(turnOrder(waiting, true))).toEqual([1, 4, 2, 5, 3]);
  });

  it('does not count an elderly patient whose turn it was anyway', () => {
    const waiting = [one(1, 'elderly'), one(2), one(3, 'elderly')];
    expect(numbers(turnOrder(waiting, false))).toEqual([1, 3, 2]);
    expect(numbers(turnOrder(waiting, true))).toEqual([1, 3, 2]);
  });

  it('keeps nobody waiting for others who are not there', () => {
    expect(numbers(turnOrder([one(4, 'elderly'), one(5, 'elderly')], true))).toEqual([4, 5]);
  });

  it('holds while the doctor works through the queue and more elderly arrive', () => {
    let waiting = [one(1), one(2), one(3), one(4, 'elderly')];
    let ahead = false;
    const called: number[] = [];
    for (let next = 5; waiting.length > 0; next += 1) {
      const [first, ...rest] = turnOrder(waiting, ahead);
      if (!first) break;
      ahead = goesAhead(first, rest);
      called.push(first.number);
      waiting = next <= 7 ? [...rest, one(next, 'elderly')] : rest;
    }
    expect(called).toEqual([4, 1, 5, 2, 6, 3, 7]);
  });
});

describe('who was called last', () => {
  const called = (minute: number | null, wentAhead: boolean, priority: Priority = 'none') => ({
    priority,
    wentAhead,
    consultingAt: minute === null ? null : new Date(Date.UTC(2027, 0, 4, 4, minute)),
  });

  it('is the latest to go in, emergencies aside', () => {
    expect(lastWentAhead([])).toBe(false);
    expect(lastWentAhead([called(5, true, 'elderly'), called(2, false)])).toBe(true);
    expect(lastWentAhead([called(5, true, 'elderly'), called(9, false, 'emergency')])).toBe(true);
    expect(lastWentAhead([called(5, true, 'elderly'), called(9, false)])).toBe(false);
    expect(lastWentAhead([called(null, true, 'elderly')])).toBe(false);
  });
});
