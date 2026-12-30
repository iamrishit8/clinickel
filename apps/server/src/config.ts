import { z } from 'zod';

const envSchema = z.object({
  CLINICKEL_MODE: z.enum(['cloud', 'hub']),
  // All interfaces by default: clinic devices reach the hub over Wi-Fi, and containers need it.
  CLINICKEL_HOST: z.string().default('0.0.0.0'),
  CLINICKEL_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  CLINICKEL_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export interface ServerConfig {
  mode: z.infer<typeof envSchema>['CLINICKEL_MODE'];
  host: string;
  port: number;
  logLevel: z.infer<typeof envSchema>['CLINICKEL_LOG_LEVEL'];
}

/** Names the bad variables but never their values, which may be secrets. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  readonly variables: string[];

  constructor(variables: string[]) {
    super(`Missing or invalid configuration: ${variables.join(', ')}`);
    this.variables = variables;
  }
}

export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  // An empty variable means "not set", so that defaults apply.
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(set);
  if (!parsed.success) {
    throw new ConfigError([...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]);
  }
  return {
    mode: parsed.data.CLINICKEL_MODE,
    host: parsed.data.CLINICKEL_HOST,
    port: parsed.data.CLINICKEL_PORT,
    logLevel: parsed.data.CLINICKEL_LOG_LEVEL,
  };
}
