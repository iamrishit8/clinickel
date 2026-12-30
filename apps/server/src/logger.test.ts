import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.ts';
import { describeError, scrubText } from './redact.ts';

// Made-up values; nothing here belongs to a real person.
const PHONE = '98765 43210';
const NAME = 'Test Patient';

function capture(level: 'debug' | 'info' = 'info') {
  const lines: string[] = [];
  return { lines, logger: createLogger(level, (line) => lines.push(line)) };
}

describe('logger', () => {
  it('hides every field that is not listed as safe, at any depth', () => {
    const { lines, logger } = capture();
    logger.info('patient saved', {
      name: NAME,
      patient: { status: NAME },
      age: 42,
      status: 201,
      check: { diagnosis: 'asthma', mode: 'hub' },
    });
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      level: 'info',
      event: 'patient saved',
      name: '[redacted]',
      patient: '[redacted]',
      age: '[redacted]',
      status: 201,
      check: { diagnosis: '[redacted]', mode: 'hub' },
    });
  });

  it('keeps reserved keys and drops levels below the minimum', () => {
    const { lines, logger } = capture();
    logger.debug('noise');
    logger.info('real', { event: 'spoofed', level: 'error' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ event: 'real', level: 'info' });
  });

  it('logs an error without its message', () => {
    const { lines, logger } = capture();
    const error = Object.assign(new Error(`duplicate key: ${NAME}\n    at ${PHONE}`), {
      code: '23505',
    });
    logger.error('save failed', { error });
    expect(lines[0]).not.toContain(NAME);
    expect(lines[0]).not.toContain(PHONE);
    expect(lines[0]).toContain('"errorCode":"23505"');
    expect(lines[0]).toContain('logger.test.ts');
  });

  it('survives circular and unprintable values', () => {
    const { lines, logger } = capture();
    const loop: unknown[] = [1n];
    loop.push(loop);
    logger.info('odd', { check: loop });
    expect(JSON.parse(lines[0] ?? '').check).toEqual(['[redacted]', '[redacted]']);
  });
});

describe('scrubText', () => {
  it.each([
    PHONE,
    '+91-9876543210',
    '1234 5678 9012',
    '12-3456-7890-1234',
    'someone@example.com',
    'someone@upi',
  ])('removes %s', (value) => {
    expect(scrubText(`value ${value}.`)).not.toContain(value);
  });

  it.each([
    '0b9f1c2e-1234-4abc-9def-123456789012',
    'node_modules/.pnpm/hono@5.0.6/node_modules/hono/dist/compose.js:22:17',
    'port 3000 after 1500 ms',
  ])('keeps %s', (value) => {
    expect(scrubText(value)).toBe(value);
  });
});

describe('describeError', () => {
  it('records only the type of a non-error', () => {
    expect(describeError(NAME)).toEqual({ errorName: 'string' });
  });
});
