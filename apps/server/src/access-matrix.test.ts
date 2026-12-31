import { readFileSync } from 'node:fs';
import { ALL_PERMISSIONS, STAFF_ROLES } from '@clinickel/core';
import { describe, expect, it } from 'vitest';

const doc = readFileSync(new URL('../../../docs/SECURITY.md', import.meta.url), 'utf8');

/** The cells of each table row that starts with a quoted action. */
const documented = doc
  .split('\n')
  .filter((line) => /^\| `[a-z_]+\.[a-z_]+` /.test(line))
  .map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );

describe('the permission matrix in SECURITY.md', () => {
  it('says what the code does', () => {
    const inCode = ALL_PERMISSIONS.map(({ action, roles, system }) => [
      `\`${action}\``,
      ...STAFF_ROLES.map((role) => (roles.includes(role) ? 'yes' : '')),
      system ? 'yes' : '',
    ]);
    expect(documented.sort()).toEqual(inCode.sort());
  });

  it('names each action once', () => {
    const actions = ALL_PERMISSIONS.map(({ action }) => action);
    expect(new Set(actions).size).toBe(actions.length);
  });
});
