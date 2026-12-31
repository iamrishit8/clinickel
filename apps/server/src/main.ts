import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSmsSimulator } from '@clinickel/adapters';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAuth } from './auth/service.ts';
import { ConfigError, loadConfig, type ServerConfig } from './config.ts';
import { openDatabase } from './database.ts';
import { createSecureListener } from './hub/listen.ts';
import { createLogger, type Logger } from './logger.ts';
import { workOutbox } from './pipeline/outbox.ts';
import { describeError } from './redact.ts';
import { httpCloudLink } from './sync/client.ts';
import { startSync } from './sync/loop.ts';

const SHUTDOWN_LIMIT_MS = 10_000;
/** Where `pnpm --filter @clinickel/web build` puts the staff app. */
const WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

function readConfig(): ServerConfig {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    createLogger('error').error('invalid configuration', { variables: error.variables });
    process.exit(1);
  }
}

/** Node's default crash report prints the error message, which may hold personal data. */
function logCrashes(logger: Logger): void {
  const crash = (error: unknown) => {
    logger.error('crashed', describeError(error));
    process.exit(1);
  };
  process.on('uncaughtException', crash);
  process.on('unhandledRejection', crash);
}

async function start(): Promise<void> {
  const config = readConfig();
  const logger = createLogger(config.logLevel);
  logCrashes(logger);

  const database = await openDatabase(config, logger);
  // No handlers yet; each phase adds those for its events.
  await workOutbox(database, {}, logger);
  const webBuilt = existsSync(join(WEB_DIR, 'index.html'));
  if (!webBuilt) logger.warn('web app not built, serving the API only');
  // The only message service until real accounts exist (16.2).
  const sms = createSmsSimulator();
  // HTTPS with the hub's own certificate, so that other devices can install the app and use
  // their cameras with no internet.
  const secure =
    config.tls && (await createSecureListener({ ...config.tls, host: config.host, logger }));
  const app = createApp({
    api: { database, auth: createAuth({ database, sms, logger }) },
    // Configuration refuses demo data in the cloud, so this shows invented people's codes only.
    ...(config.seedDemo && { smsInbox: sms }),
    ...(webBuilt && { webDir: WEB_DIR }),
    ...(secure && { localTls: secure }),
    config,
    logger,
    healthChecks: [{ name: 'database', check: () => database.ping() }],
  });
  await secure?.start(app.fetch);
  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ port }) =>
    logger.info('server started', {
      mode: config.mode,
      host: config.host,
      port,
      ...(secure && { httpsPort: secure.port() }),
    }),
  );

  const stopSync = new AbortController();
  const sync =
    config.sync &&
    startSync({
      database,
      clinicId: config.sync.clinicId,
      cloud: httpCloudLink({ ...config.sync, signal: stopSync.signal }),
      logger,
    });

  const stop = (signal: string) => {
    logger.info('server stopping', { signal });
    setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
    const stopped = new Promise((resolve) => server.close(resolve));
    stopSync.abort();
    Promise.all([stopped, secure?.close(), sync?.stop()]).then(() => {
      database.close().then(
        () => process.exit(0),
        (error: unknown) => {
          logger.error('database did not close', describeError(error));
          process.exit(1);
        },
      );
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

await start();
