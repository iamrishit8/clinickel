/** The hub's line to the cloud over HTTPS. */
import {
  syncPullLogOutput,
  syncPullOutput,
  syncPushLogOutput,
  syncPushOutput,
  type ErrorResponse,
} from '@clinickel/contracts';
import { SCHEMA_VERSION } from '@clinickel/db';
import type { CloudLink } from './exchange.ts';

/** Carries a code and no message, so that it can be logged. */
export class SyncError extends Error {
  override readonly name = 'SyncError';
  readonly code: string;

  constructor(code: string) {
    super('Sync with the cloud failed');
    this.code = code;
  }
}

const TIMEOUT_MS = 30_000;

export function httpCloudLink({
  url,
  key,
  signal,
  send = fetch,
}: {
  url: string;
  key: string;
  /** Cuts off a request in flight when the hub stops. */
  signal?: AbortSignal;
  send?: (url: string, init: RequestInit) => Response | Promise<Response>;
}): CloudLink {
  async function post(path: string, body: object): Promise<unknown> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await send(new URL(path, url).href, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ schema: SCHEMA_VERSION, ...body }),
      // A redirect would carry the key somewhere else.
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      const failed = (await response.json().catch(() => null)) as ErrorResponse | null;
      throw new SyncError(failed?.error.code ?? 'unavailable');
    }
    return response.json();
  }

  return {
    pull: async (after) => syncPullOutput.parse(await post('/api/sync/pull', { after })),
    push: async (changes, more) =>
      syncPushOutput.parse(await post('/api/sync/push', { changes, more })),
    pullLog: async (after) => syncPullLogOutput.parse(await post('/api/sync/pull-log', { after })),
    pushLog: async (entries) => {
      syncPushLogOutput.parse(await post('/api/sync/push-log', { entries }));
    },
  };
}
