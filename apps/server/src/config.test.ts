import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it.each(['cloud', 'hub'] as const)('starts in %s mode with only the mode set', (mode) => {
    expect(loadConfig({ CLINICKEL_MODE: mode, CLINICKEL_PORT: '' })).toEqual({
      mode,
      host: '0.0.0.0',
      port: 3000,
      logLevel: 'info',
    });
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
