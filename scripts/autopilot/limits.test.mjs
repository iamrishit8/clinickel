import { describe, expect, it } from 'vitest';
import { classify } from './limits.mjs';

const lines = (...events) => events.map((e) => JSON.stringify(e)).join('\n');
const now = 1_000_000_000_000;

describe('classify', () => {
  it('accepts a clean result', () => {
    expect(classify(lines({ type: 'result', is_error: false }), 0, now).kind).toBe('ok');
  });

  it('waits until the reported reset time', () => {
    const out = lines(
      {
        type: 'rate_limit_event',
        rate_limit_info: { status: 'rejected', resetsAt: now / 1000 + 600 },
      },
      { type: 'result', is_error: true, result: 'stopped' },
    );
    expect(classify(out, 1, now)).toEqual({ kind: 'limit', resumeAt: now + 660_000 });
  });

  it('falls back to a fixed wait when no reset time is given', () => {
    const out = lines({ type: 'result', is_error: true, result: "You've hit your session limit" });
    expect(classify(out, 1, now)).toEqual({ kind: 'limit', resumeAt: now + 900_000 });
  });

  it('ignores limit wording inside ordinary assistant output', () => {
    const out = lines(
      { type: 'assistant', message: 'add a rate limit' },
      { type: 'result', is_error: true, result: 'max turns' },
    );
    expect(classify(out, 1, now).kind).toBe('error');
  });

  it('reports a signed-out CLI', () => {
    expect(classify('Invalid API key · Please run /login', 1, now).kind).toBe('auth');
  });
});
