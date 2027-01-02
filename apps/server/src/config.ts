import { z } from 'zod';
import { parseRecoveryCode } from './backup/key.ts';
import { HUB_KEY_PATTERN } from './sync/key.ts';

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
  // Hub only, both or neither: where to sync and the key the owner registered in the cloud.
  CLINICKEL_CLOUD_URL: z.url({ protocol: /^https?$/ }).optional(),
  CLINICKEL_SYNC_KEY: z.string().regex(HUB_KEY_PATTERN).optional(),
  // The built staff app. Unset in the repository, where its usual place is known.
  CLINICKEL_WEB_DIR: z.string().optional(),
  // Hub only: the recovery code backups are encrypted with. Unset, no backups are made.
  CLINICKEL_BACKUP_KEY: z.string().optional(),
  // A second place for each backup, ideally another disk.
  CLINICKEL_BACKUP_COPY_DIR: z.string().optional(),
  // Hub only, set by the updater: its record of releases, shown to the owner.
  CLINICKEL_HUB_STATE: z.string().optional(),
  // The clinic's own Claude API key, for reading photos of paper. Unset, they are not read.
  CLINICKEL_CLAUDE_API_KEY: z.string().optional(),
  // The clinic's own Sarvam key, for writing out dictation. Unset, there is none.
  CLINICKEL_SARVAM_API_KEY: z.string().optional(),
  CLINICKEL_SEED_DEMO: z.enum(['true', 'false']).default('false'),
  // With the demo clinic: invented visits, queue and bookings. Off for the browser tests.
  CLINICKEL_SEED_DEMO_ACTIVITY: z.enum(['true', 'false']).default('true'),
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
  demoActivity: boolean;
  webDir: string | undefined;
  /** Absent in the cloud, with an external database, and with no key. */
  backup: { key: Buffer; dataDir: string; copyDir: string | undefined } | undefined;
  /** Where the updater records releases, when the hub was installed with it. */
  hubState: string | undefined;
  claudeApiKey: string | undefined;
  sarvamApiKey: string | undefined;
  /** Absent in the cloud, and on a hub that syncs nowhere. */
  sync: { url: string; key: string; clinicId: string } | undefined;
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

  const cloudUrl = values.CLINICKEL_CLOUD_URL;
  const key = values.CLINICKEL_SYNC_KEY;
  if (Boolean(cloudUrl) !== Boolean(key)) {
    throw new ConfigError([cloudUrl ? 'CLINICKEL_SYNC_KEY' : 'CLINICKEL_CLOUD_URL']);
  }
  if (cloudUrl) {
    const { protocol, hostname } = new URL(cloudUrl);
    // Patient records and the key travel on this line: unencrypted only to this same computer.
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
    if (cloud || (protocol !== 'https:' && !local)) throw new ConfigError(['CLINICKEL_CLOUD_URL']);
    // Invented patients must not reach the cloud either.
    if (seedDemo) throw new ConfigError(['CLINICKEL_SEED_DEMO']);
  }

  const backupKey = values.CLINICKEL_BACKUP_KEY
    ? parseRecoveryCode(values.CLINICKEL_BACKUP_KEY)
    : undefined;
  if (values.CLINICKEL_BACKUP_KEY && !backupKey) throw new ConfigError(['CLINICKEL_BACKUP_KEY']);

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
    demoActivity: seedDemo && values.CLINICKEL_SEED_DEMO_ACTIVITY === 'true',
    webDir: values.CLINICKEL_WEB_DIR,
    claudeApiKey: values.CLINICKEL_CLAUDE_API_KEY,
    sarvamApiKey: values.CLINICKEL_SARVAM_API_KEY,
    hubState: cloud ? undefined : values.CLINICKEL_HUB_STATE,
    backup:
      backupKey && !cloud && !url
        ? {
            key: backupKey,
            dataDir: values.CLINICKEL_DATA_DIR,
            copyDir: values.CLINICKEL_BACKUP_COPY_DIR,
          }
        : undefined,
    sync:
      cloudUrl && key
        ? { url: cloudUrl, key, clinicId: HUB_KEY_PATTERN.exec(key)?.[1] ?? '' }
        : undefined,
  };
}
