import { describe, expect, it } from 'vitest';
import {
  mergeFields,
  mergeLoopBreaks,
  overlappingPeriods,
  sameValue,
  type Version,
} from './merge.ts';

const version = (
  fields: Record<string, unknown>,
  times: Record<string, number> = {},
  changedAt = '2026-01-01T00:00:00+00:00',
): Version => ({
  data: {
    full_name: 'A',
    phone: '1',
    date_of_birth: null,
    date_of_birth_estimated: false,
    updated_at: changedAt,
    field_times: times,
    ...fields,
  },
  changedAt,
});

const together = [['date_of_birth', 'date_of_birth_estimated']];

/** Both sides must reach the same record. */
function merge(a: Version, b: Version) {
  const merged = mergeFields(a, b, together);
  expect(sameValue(merged, mergeFields(b, a, together))).toBe(true);
  return merged;
}

describe('merging two versions of a record', () => {
  it('takes each field from whichever side changed it later', () => {
    const merged = merge(
      version({ full_name: 'Here', phone: '2' }, { full_name: 20, phone: 10 }),
      version({ full_name: 'There', phone: '3' }, { full_name: 10, phone: 30 }),
    );
    expect(merged).toMatchObject({ full_name: 'Here', phone: '3' });
    expect(merged['field_times']).toEqual({ full_name: 20, phone: 30 });
  });

  it('keeps a change made to a field the other side left alone', () => {
    const merged = merge(
      version({ phone: '2' }, { phone: 10 }, '2026-01-01T00:00:00+00:00'),
      version({ full_name: 'B' }, { full_name: 5 }, '2026-01-02T00:00:00+00:00'),
    );
    expect(merged).toMatchObject({ full_name: 'B', phone: '2' });
  });

  it('never splits fields that belong together', () => {
    const merged = merge(
      version(
        { date_of_birth: '1980-01-01', date_of_birth_estimated: true },
        { date_of_birth: 10, date_of_birth_estimated: 10 },
      ),
      version({ date_of_birth: '1981-05-05' }, { date_of_birth: 20 }),
    );
    expect(merged).toMatchObject({ date_of_birth: '1981-05-05', date_of_birth_estimated: false });
  });

  it('falls back to the later record for a field with no time', () => {
    const merged = merge(
      version({ full_name: 'Old' }, {}, '2026-01-01T00:00:00+00:00'),
      version({ full_name: 'New' }, {}, '2026-01-02T00:00:00+00:00'),
    );
    expect(merged['full_name']).toBe('New');
  });
});

describe('merges that point at each other', () => {
  const link = (id: string, into: string, day: number) => ({
    id,
    into,
    at: `2026-01-0${day}T00:00:00+00:00`,
  });

  it('undoes the earliest merge in each ring and leaves chains alone', () => {
    expect(mergeLoopBreaks([link('a', 'b', 2), link('b', 'a', 1)])).toEqual(['b']);
    expect(mergeLoopBreaks([link('a', 'b', 3), link('b', 'c', 1), link('c', 'a', 2)])).toEqual([
      'b',
    ]);
    expect(mergeLoopBreaks([link('x', 'a', 1), link('a', 'b', 2), link('b', 'c', 3)])).toEqual([]);
  });
});

describe('opening hours set on both sides', () => {
  const period = (opens: string, closes: string, day: number, at: number, branchId = 'one') => ({
    branchId,
    day,
    opens,
    closes,
    changedAt: `2026-01-0${at}T00:00:00+00:00`,
  });

  it('drops the earlier of two that overlap, and nothing else', () => {
    const earlier = period('09:00', '13:00', 1, 1);
    const dropped = overlappingPeriods([
      earlier,
      period('08:00', '12:00', 1, 2),
      period('17:00', '20:00', 1, 1),
      period('09:00', '13:00', 2, 1),
      period('09:00', '13:00', 1, 1, 'two'),
    ]);
    expect(dropped).toEqual([earlier]);
  });
});
