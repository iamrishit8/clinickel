/** One HTTP call to a speech service, with its failures told apart. */
import { TranscriberError } from './transcriber.ts';

const TIMEOUT_MS = 30_000;

export async function ask(send: typeof fetch, url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await send(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new TranscriberError('unreachable');
  }
  if (response.status === 429 || response.status >= 500) {
    throw new TranscriberError('unreachable');
  }
  if (!response.ok) throw new TranscriberError('rejected');
  try {
    return await response.json();
  } catch {
    throw new TranscriberError('unusable');
  }
}
