import type { Database } from '@clinickel/db';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../logger.ts';
import type { CloudLink } from './exchange.ts';
import { startSync } from './loop.ts';

describe('the sync loop', () => {
  it('keeps trying while offline, saying so once, and stops when told', async () => {
    vi.useFakeTimers();
    try {
      const lines: string[] = [];
      let rounds = 0;
      // The round fails at its first step, as it does with no line to the cloud.
      const database = {
        withTenant: () => {
          rounds += 1;
          return Promise.reject(new Error('offline'));
        },
      } as unknown as Database;
      const loop = startSync({
        database,
        clinicId: 'clinic',
        // Never reached.
        cloud: {} as CloudLink,
        logger: createLogger('info', (line) => lines.push(line)),
        intervalMs: 1000,
      });
      await vi.advanceTimersByTimeAsync(3500);
      expect(rounds).toBe(4);
      expect(lines).toHaveLength(1);
      await loop.stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(rounds).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
