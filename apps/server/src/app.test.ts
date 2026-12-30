import { AppError } from '@clinickel/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, type AppOptions } from './app.ts';
import { loadConfig } from './config.ts';
import { createLogger } from './logger.ts';
import { parseInput } from './validate.ts';

const SECRET = 'Test Patient 9876543210';

function setup(options: Partial<AppOptions> = {}, mode = 'hub') {
  const lines: string[] = [];
  const logger = createLogger('debug', (line) => lines.push(line));
  const app = createApp({
    config: loadConfig({ CLINICKEL_MODE: mode, CLINICKEL_DATABASE_URL: 'postgres://db/unused' }),
    logger,
    ...options,
  });
  app.get('/patients/:phone', (c) => c.json({}));
  app.get('/boom', () => {
    throw new Error(SECRET);
  });
  app.get('/odd', () => {
    throw SECRET;
  });
  app.get('/taken', () => {
    throw new AppError('conflict', 'That slot is already booked.');
  });
  app.get('/check', (c) => c.json(parseInput(z.object({ age: z.number() }), c.req.query())));
  return { app, lines };
}

describe('health', () => {
  it.each(['cloud', 'hub'])('is live and ready in %s mode', async (mode) => {
    const { app } = setup({}, mode);
    const live = await app.request('/health/live');
    expect(await live.json()).toMatchObject({ status: 'ok', mode });
    const ready = await app.request('/health/ready');
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ status: 'ok', checks: [] });
  });

  it('reports failing and hanging checks without saying why', async () => {
    const { app, lines } = setup({
      healthTimeoutMs: 10,
      healthChecks: [
        { name: 'good', check: async () => {} },
        { name: 'broken', check: () => Promise.reject(new Error(SECRET)) },
        { name: 'stuck', check: () => new Promise(() => {}) },
      ],
    });
    const response = await app.request('/health/ready');
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body).checks).toEqual([
      { name: 'good', status: 'ok' },
      { name: 'broken', status: 'failed' },
      { name: 'stuck', status: 'failed' },
    ]);
    expect(body + lines.join()).not.toContain(SECRET);
    expect(lines.join()).toContain('TimeoutError');
  });
});

describe('errors', () => {
  it.each(['/boom', '/odd'])('hides the details of an unexpected failure at %s', async (path) => {
    const { app, lines } = setup();
    const response = await app.request(path);
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(JSON.parse(body).error).toMatchObject({
      code: 'internal',
      requestId: response.headers.get('x-request-id'),
    });
    expect(body + lines.join()).not.toContain('Test Patient');
    expect(lines.join()).toContain('request failed');
  });

  it('returns expected failures with their code', async () => {
    const response = await setup().app.request('/taken');
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: 'conflict', message: 'That slot is already booked.' },
    });
  });

  it('lists the fields that failed validation', async () => {
    const response = await setup().app.request('/check?age=old');
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: 'validation_failed', issues: [{ path: 'age' }] },
    });
  });

  it('answers unknown routes in the same shape', async () => {
    const response = await setup().app.request('/nothing');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('requests', () => {
  it('logs the route pattern, never the address', async () => {
    const { app, lines } = setup();
    await app.request('/patients/9876543210?name=Test');
    await app.request('/unknown/9876543210');
    expect(lines.join()).toContain('"route":"/patients/:phone"');
    expect(lines.join()).not.toMatch(/9876543210|Test/);
  });

  it('forbids caching and sends HSTS only from the cloud', async () => {
    const hub = await setup({}, 'hub').app.request('/health/live');
    const cloud = await setup({}, 'cloud').app.request('/health/live');
    expect(hub.headers.get('cache-control')).toBe('no-store');
    expect(hub.headers.get('strict-transport-security')).toBeNull();
    expect(cloud.headers.get('strict-transport-security')).not.toBeNull();
  });
});
