// Classifies how a `claude -p --output-format stream-json` session ended.

const LIMIT = /(usage|rate|session|weekly|5-hour) limit|limit reached|hit your .{0,20}limit/i;
const AUTH = /invalid api key|please run \/login|authentication_error|not logged in|oauth token/i;
const DEFAULT_WAIT_MS = 15 * 60_000;

function events(output) {
  return output.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/**
 * Only error results and non-JSON stderr lines are inspected, so a session that merely
 * writes about rate limiting is never mistaken for one that hit a limit.
 */
export function classify(output, exitCode, now = Date.now()) {
  const parsed = events(output);
  const result = parsed.findLast((e) => e.type === 'result');
  if (result && !result.is_error && exitCode === 0) return { kind: 'ok' };

  const stderr = output.split('\n').filter((l) => l && !l.startsWith('{'));
  const errorText = [result?.result, ...(result?.errors ?? []), ...stderr].join('\n');
  const rejected = parsed.findLast(
    (e) => e.type === 'rate_limit_event' && e.rate_limit_info?.status === 'rejected',
  );

  if (rejected || LIMIT.test(errorText)) {
    const resetsAt = (rejected?.rate_limit_info?.resetsAt ?? 0) * 1000;
    return { kind: 'limit', resumeAt: resetsAt > now ? resetsAt + 60_000 : now + DEFAULT_WAIT_MS };
  }
  if (AUTH.test(errorText)) return { kind: 'auth' };
  if (/overloaded|ECONNRESET|ENOTFOUND|ETIMEDOUT|fetch failed|API Error: 5\d\d/i.test(errorText)) {
    return { kind: 'transient', resumeAt: now + 2 * 60_000 };
  }
  return { kind: 'error' };
}
