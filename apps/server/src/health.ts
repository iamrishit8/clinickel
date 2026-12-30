import type { CheckResult, ServerMode } from '@clinickel/contracts';
import { Hono } from 'hono';
import type { Logger } from './logger.ts';
import { describeError } from './redact.ts';

/**
 * Something the server cannot work without. Never register an internet service
 * here: a hub must stay ready while the internet is down.
 */
export interface HealthCheck {
  name: string;
  /** Resolves when healthy, rejects when not. */
  check: () => Promise<unknown>;
}

interface HealthOptions {
  mode: ServerMode;
  version: string;
  logger: Logger;
  checks: HealthCheck[];
  timeoutMs: number;
}

async function withTimeout(work: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error('Health check timed out');
      error.name = 'TimeoutError';
      reject(error);
    }, timeoutMs);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function healthRoutes({ mode, version, logger, checks, timeoutMs }: HealthOptions) {
  const run = async ({ name, check }: HealthCheck): Promise<CheckResult> => {
    try {
      await withTimeout(Promise.resolve().then(check), timeoutMs);
      return { name, status: 'ok' };
    } catch (error) {
      logger.warn('health check failed', { check: name, ...describeError(error) });
      return { name, status: 'failed' };
    }
  };

  return new Hono()
    .get('/live', (c) => c.json({ status: 'ok' as const, mode, version }))
    .get('/ready', async (c) => {
      const results = await Promise.all(checks.map(run));
      const healthy = results.every((result) => result.status === 'ok');
      return c.json(
        { status: healthy ? ('ok' as const) : ('failed' as const), mode, version, checks: results },
        healthy ? 200 : 503,
      );
    });
}
