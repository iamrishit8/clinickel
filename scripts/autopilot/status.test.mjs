import { describe, expect, it } from 'vitest';
import { nextAction, parseStatus, setState } from './status.mjs';

const doc = (marks) => marks.map(([mark, id]) => `- [${mark}] ${id} Title ${id}`).join('\n');
const next = (marks, pushed = []) => nextAction(parseStatus(doc(marks)), new Set(pushed));

describe('nextAction', () => {
  it('builds the first unfinished package', () => {
    expect(
      next([
        ['x', '0.1'],
        [' ', '0.2'],
        [' ', '1.1'],
      ]).pkg.id,
    ).toBe('0.2');
  });

  it('pushes a finished phase before starting the next', () => {
    expect(
      next([
        ['x', '0.1'],
        [' ', '1.1'],
      ]),
    ).toEqual({ type: 'push', phase: 0 });
    expect(
      next(
        [
          ['x', '0.1'],
          [' ', '1.1'],
        ],
        [0],
      ).pkg.id,
    ).toBe('1.1');
  });

  it('halts when a foundation package is blocked', () => {
    expect(
      next([
        ['!', '2.1'],
        [' ', '4.1'],
      ]).type,
    ).toBe('halt');
  });

  it('skips a later blocked phase without pushing it', () => {
    expect(
      next([
        ['!', '5.1'],
        [' ', '5.2'],
        [' ', '7.1'],
      ]).pkg.id,
    ).toBe('7.1');
    expect(next([['!', '5.1']]).type).toBe('finished');
  });

  it('reads split and review ids', () => {
    expect(
      parseStatus(
        doc([
          ['x', '3.2b'],
          [' ', '3.R'],
        ]),
      ).map((p) => p.id),
    ).toEqual(['3.2b', '3.R']);
  });
});

describe('setState', () => {
  it('changes only the named package', () => {
    const out = setState(
      doc([
        [' ', '1.1'],
        [' ', '1.10'],
      ]),
      '1.1',
      'blocked',
    );
    expect(parseStatus(out).map((p) => p.state)).toEqual(['blocked', 'pending']);
  });
});
