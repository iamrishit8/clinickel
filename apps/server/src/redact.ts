/**
 * Removes personal data from anything about to be logged.
 *
 * Fields are hidden unless their name is listed as safe, because names, addresses
 * and clinical text cannot be recognised by their shape. Add a name here only if
 * it can never hold data about a person.
 */
const SAFE_FIELDS = new Set([
  'check',
  'durationMs',
  'errorCode',
  'errorName',
  'held',
  'host',
  'httpsPort',
  'job',
  'method',
  'mode',
  'port',
  'requestId',
  'route',
  'seeds',
  'signal',
  'stack',
  'status',
  'variables',
  'version',
]);

export const REDACTED = '[redacted]';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// Ten or more digits, optionally grouped: phone, Aadhaar, ABHA and account numbers.
const LONG_NUMBER = String.raw`\+?\d(?:[ -]?\d){9,}`;
const UUID_OR_NUMBER = new RegExp(`(${UUID})|${LONG_NUMBER}`, 'gi');
// Email, UPI and ABHA addresses. The domain starts with a letter, so `pkg@1.2.3` survives.
const ADDRESS = /[a-z0-9._%+-]+@[a-z][a-z0-9.-]*/gi;

/** Second line of defence for free text that is otherwise safe to log. */
export function scrubText(text: string): string {
  return text
    .replace(ADDRESS, REDACTED)
    .replace(UUID_OR_NUMBER, (_match, uuid: string | undefined) => uuid ?? REDACTED);
}

/**
 * Error messages often quote the offending value (database errors quote the row),
 * so only the error's type, code and stack frames are kept.
 */
export function describeError(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) return { errorName: typeof error };
  const { name, message, stack = '' } = error;
  const messageAt = message ? stack.indexOf(message) : -1;
  const frames = (messageAt < 0 ? stack : stack.slice(messageAt + message.length))
    .split('\n')
    .filter((line) => /^\s+at /.test(line));
  const code = 'code' in error ? error.code : undefined;
  return {
    errorName: name,
    ...(typeof code === 'string' && /^\w{1,40}$/.test(code) ? { errorCode: code } : {}),
    stack: frames.join('\n'),
  };
}

function redactValue(value: unknown, seen: Set<object>): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (typeof value === 'boolean' || value === null || value === undefined) return value;
  if (typeof value === 'number')
    return scrubText(String(value)) === String(value) ? value : REDACTED;
  if (typeof value !== 'object') return REDACTED;
  if (value instanceof Error) return redactFields(describeError(value), seen);
  if (seen.has(value)) return REDACTED;
  seen.add(value);
  const result = Array.isArray(value)
    ? value.map((item) => redactValue(item, seen))
    : redactFields(value as Record<string, unknown>, seen);
  seen.delete(value);
  return result;
}

export function redactFields(
  fields: Record<string, unknown>,
  seen = new Set<object>(),
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      SAFE_FIELDS.has(key) || value instanceof Error ? redactValue(value, seen) : REDACTED,
    ]),
  );
}
