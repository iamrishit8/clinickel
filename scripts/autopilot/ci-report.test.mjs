import { expect, it } from 'vitest';
import { failureNote } from './ci-report.mjs';

const run = (conclusion, databaseId) => ({ conclusion, databaseId, headSha: 'abcdef1234' });

it('reports the newest finished run only', () => {
  expect(failureNote([run('', 3), run('failure', 2), run('success', 1)])).toContain(
    'gh run view 2',
  );
  expect(failureNote([run('success', 2), run('failure', 1)])).toBeNull();
  expect(failureNote([run('cancelled', 1)])).toBeNull();
});
