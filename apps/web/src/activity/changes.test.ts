import { describe, expect, it } from 'vitest';
import { changesBetween } from './changes.ts';

describe('changesBetween', () => {
  it('shows only what differs when a record was changed', () => {
    const before = { name: 'Main', city: 'Pune', roles: ['lab'] };
    const after = { name: 'Main Road', city: 'Pune', roles: ['lab'] };
    expect(changesBetween(before, after)).toEqual([
      { field: 'name', before: 'Main', after: 'Main Road' },
    ]);
  });

  it('shows everything when only one side was recorded', () => {
    expect(changesBetween(null, { name: 'Desk' })).toEqual([
      { field: 'name', before: undefined, after: 'Desk' },
    ]);
    expect(changesBetween({ name: 'Desk' }, null)).toHaveLength(1);
    expect(changesBetween(null, null)).toEqual([]);
  });
});
