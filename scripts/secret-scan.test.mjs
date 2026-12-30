import { expect, it } from 'vitest';
import { findSecrets } from './secret-scan.mjs';

it('detects keys and passes ordinary code', () => {
  expect(findSecrets(`key = "sk-ant-${'a'.repeat(30)}"`)).toEqual(['Anthropic key']);
  expect(findSecrets('const apiKey = process.env.ANTHROPIC_API_KEY;')).toEqual([]);
});
