import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it('starts a hub with only the mode set, using its own database', () => {
    expect(loadConfig({ CLINICKEL_MODE: 'hub', CLINICKEL_PORT: '' })).toEqual({
      mode: 'hub',
      host: '0.0.0.0',
      port: 3000,
      logLevel: 'info',
      database: { kind: 'embedded', dataDir: '.data', port: 54329 },
      seedDemo: false,
      tls: { port: 3443, dataDir: '.data' },
    });
  });

  it('needs a database address in the cloud', () => {
    expect(() => loadConfig({ CLINICKEL_MODE: 'cloud' })).toThrow('CLINICKEL_DATABASE_URL');
    const url = 'postgres://clinickel_app:pw@db/clinickel';
    expect(loadConfig({ CLINICKEL_MODE: 'cloud', CLINICKEL_DATABASE_URL: url }).database).toEqual({
      kind: 'external',
      url,
      adminUrl: undefined,
    });
  });

  it('never seeds invented patients in the cloud', () => {
    const load = () =>
      loadConfig({
        CLINICKEL_MODE: 'cloud',
        CLINICKEL_DATABASE_URL: 'postgres://db/clinickel',
        CLINICKEL_SEED_DEMO: 'true',
      });
    expect(load).toThrow('CLINICKEL_SEED_DEMO');
  });

  it('requires a mode', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it('names bad variables without repeating their values', () => {
    const load = () => loadConfig({ CLINICKEL_MODE: 'sk-secret', CLINICKEL_PORT: '99999' });
    expect(load).toThrow('CLINICKEL_MODE, CLINICKEL_PORT');
    expect(load).not.toThrow(/sk-secret|99999/);
  });
});
