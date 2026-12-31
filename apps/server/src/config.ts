import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const envSchema = z.object({
  CLINICKEL_MODE: z.enum(['cloud', 'hub']),
  // All interfaces by default: clinic devices reach the hub over Wi-Fi, and containers need it.
  CLINICKEL_HOST: z.string().default('0.0.0.0'),
  CLINICKEL_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  // Hub only: the cloud's HTTPS is ended by its hosting.
  CLINICKEL_HTTPS_PORT: z.coerce.number().int().min(0).max(65535).default(3443),
  CLINICKEL_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CLINICKEL_DATABASE_URL: postgresUrl.optional(),
  CLINICKEL_DATABASE_ADMIN_URL: postgresUrl.optional(),
  CLINICKEL_DATA_DIR: z.string().default('.data'),
  CLINICKEL_DATABASE_PORT: z.coerce.number().int().min(1).max(65535).default(54329),
  CLINICKEL_SEED_DEMO: z.enum(['true', 'false']).default('false'),
});

export type DatabaseConfig =
  /** The Postgres that ships with Clinickel. Hub only. */
  | { kind: 'embedded'; dataDir: string; port: number }
  /** `adminUrl`, when given, is used to migrate at start. */
  | { kind: 'external'; url: string; adminUrl: string | undefined };

export interface ServerConfig {
  mode: z.infer<typeof envSchema>['CLINICKEL_MODE'];
  host: string;
  port: number;
  /** The hub's HTTPS port, and where its certificates live. Absent in the cloud. */
  tls: { port: number; dataDir: string } | undefined;
  logLevel: z.infer<typeof envSchema>['CLINICKEL_LOG_LEVEL'];
  database: DatabaseConfig;
  seedDemo: boolean;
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
  const values = parsed.data;
  const cloud = values.CLINICKEL_MODE === 'cloud';
  const url = values.CLINICKEL_DATABASE_URL;
  const seedDemo = values.CLINICKEL_SEED_DEMO === 'true';

  if (cloud && !url) throw new ConfigError(['CLINICKEL_DATABASE_URL']);
  // Invented patients must never appear among real ones.
  if (cloud && seedDemo) throw new ConfigError(['CLINICKEL_SEED_DEMO']);

  return {
    mode: values.CLINICKEL_MODE,
    host: values.CLINICKEL_HOST,
    port: values.CLINICKEL_PORT,
    tls: cloud
      ? undefined
      : { port: values.CLINICKEL_HTTPS_PORT, dataDir: values.CLINICKEL_DATA_DIR },
    logLevel: values.CLINICKEL_LOG_LEVEL,
    database: url
      ? { kind: 'external', url, adminUrl: values.CLINICKEL_DATABASE_ADMIN_URL }
      : {
          kind: 'embedded',
          dataDir: values.CLINICKEL_DATA_DIR,
          port: values.CLINICKEL_DATABASE_PORT,
        },
    seedDemo,
  };
}
