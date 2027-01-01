import { createHash } from 'node:crypto';
import { HUB_KEY_PATTERN } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { newHubKey } from './key.ts';

const CLINIC = '019b76da-a800-7000-8000-00000000d300';

describe('newHubKey', () => {
  it('makes a key the cloud accepts, and the hash it will compare', async () => {
    const { key, keyHash } = await newHubKey(CLINIC);
    const [, clinicId, secret = ''] = HUB_KEY_PATTERN.exec(key) ?? [];

    expect(clinicId).toBe(CLINIC);
    expect(keyHash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect((await newHubKey(CLINIC)).key).not.toBe(key);
  });
});
