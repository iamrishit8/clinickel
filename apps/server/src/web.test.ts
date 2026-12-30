import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createLogger } from './logger.ts';

let webDir: string;
beforeAll(() => {
  webDir = mkdtempSync(join(tmpdir(), 'clinickel-web-'));
  mkdirSync(join(webDir, 'assets'));
  writeFileSync(join(webDir, 'index.html'), '<title>app</title>');
  writeFileSync(join(webDir, 'assets', 'app-abc.js'), 'export {};');
});
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

const app = () =>
  createApp({
    config: loadConfig({ CLINICKEL_MODE: 'hub' }),
    logger: createLogger('error'),
    webDir,
  });

describe('the staff app', () => {
  it('is served at the root and checked again every time', async () => {
    const response = await app().request('/');
    expect(await response.text()).toContain('<title>app</title>');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  it('lets hashed assets be kept for good', async () => {
    const response = await app().request('/assets/app-abc.js');
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(response.headers.get('cache-control')).toContain('immutable');
  });

  it('leaves the API uncached and unknown paths not found', async () => {
    const health = await app().request('/health/live');
    expect(health.headers.get('cache-control')).toBe('no-store');
    const missing = await app().request('/nothing');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
  });
});
