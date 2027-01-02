import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claudeReaderWithKey,
  claudeSpokenReaderWithKey,
  createDemoSpokenReader,
  createDemoTranscriber,
  sarvamTranscriber,
  createDemoDrugCatalogue,
  createDemoPageReader,
  createSmsSimulator,
  createUpiSimulator,
  createWhatsAppSimulator,
  demoWhatsAppHistory,
} from '@clinickel/adapters';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { startBackups } from './backup/backup.ts';
import { createAuth } from './auth/service.ts';
import { ConfigError, loadConfig, type ServerConfig } from './config.ts';
import { openDatabase } from './database.ts';
import { createSecureListener } from './hub/listen.ts';
import { createLogger, type Logger } from './logger.ts';
import { workOutbox } from './pipeline/outbox.ts';
import { readerFor } from './paper/reader.ts';
import { paperEvents, readPageJob } from './paper/reading.ts';
import { delayEvents, deliverDelayMessage } from './queue/delay-delivery.ts';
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
  // Whoever was reading the log has gone, as when the supervisor is killed. Stopping cleanly, and
  // the database with it, matters more than the lines lost.
  process.stdout.on('error', () => {});
  process.stderr.on('error', () => {});
  // Listened for from the start, so that a request made while starting is not lost. Under the
  // hub's supervisor it comes over a channel: Windows has no signal that asks a program to stop.
  // The channel closing means the supervisor has gone.
  const stopRequested = new Promise<string>((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
    if (!process.send) return;
    process.on('message', (message) => {
      if (message === 'stop') resolve('supervisor');
    });
    process.once('disconnect', () => resolve('supervisor gone'));
  });

  const database = await openDatabase(config, logger);
  // Each phase adds handlers for its events.
  await workOutbox(database, { ...delayEvents(database), ...paperEvents(database) }, logger);
  // With no key, only the demo clinic's photos are "read", by the simulator.
  const reader = config.claudeApiKey
    ? claudeReaderWithKey(config.claudeApiKey)
    : config.seedDemo
      ? createDemoPageReader()
      : undefined;
  const readers = readerFor(reader);
  await database.jobs.workReads((job) => readPageJob({ database, readers, logger }, job));
  // With no key, only the demo clinic's recordings are "written out", by the simulator.
  const transcriber = config.sarvamApiKey
    ? sarvamTranscriber(config.sarvamApiKey)
    : config.seedDemo
      ? createDemoTranscriber()
      : undefined;
  // The same key and rule as for photos of paper.
  const spokenReader = config.claudeApiKey
    ? claudeSpokenReaderWithKey(config.claudeApiKey)
    : config.seedDemo
      ? createDemoSpokenReader()
      : undefined;
  const webDir = config.webDir ?? WEB_DIR;
  const webBuilt = existsSync(join(webDir, 'index.html'));
  if (!webBuilt) logger.warn('web app not built, serving the API only');
  // The only message service until real accounts exist (16.2).
  const sms = createSmsSimulator();
  await database.jobs.workSends((job) => deliverDelayMessage({ database, sms, logger }, job));
  // HTTPS with the hub's own certificate, so that other devices can install the app and use
  // their cameras with no internet.
  const secure =
    config.tls && (await createSecureListener({ ...config.tls, host: config.host, logger }));
  const app = createApp({
    api: { database, auth: createAuth({ database, sms, logger }) },
    ...(reader && { pageReader: reader }),
    ...(transcriber && { transcriber }),
    ...(spokenReader && { spokenReader }),
    // Invented medicines go with invented people. No real medicine database is connected yet.
    ...(config.seedDemo && { drugs: createDemoDrugCatalogue() }),
    // Configuration refuses demo data in the cloud, so this shows invented people's codes only.
    ...(config.seedDemo && { smsInbox: sms }),
    // No real WhatsApp is connected yet (16.3): with demo data, an on-screen phone stands in.
    ...(config.seedDemo && {
      whatsappSimulator: createWhatsAppSimulator({ history: demoWhatsAppHistory() }),
    }),
    // No real gateway is connected yet, and an invented one must never confirm real money.
    ...(config.seedDemo && { upi: createUpiSimulator() }),
    ...((config.mode === 'cloud' || config.seedDemo) && { publicPages: { sms } }),
    ...(webBuilt && { webDir }),
    ...(secure && { localTls: secure }),
    // Only a hub has TLS of its own, and its data directory with it.
    ...(config.tls && {
      hubMachine: {
        dataDir: config.tls.dataDir,
        httpPort: config.port,
        tls: secure || undefined,
        backup: config.backup && { secondPlace: config.backup.copyDir !== undefined },
        statePath: config.hubState,
        syncs: config.sync !== undefined,
      },
    }),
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

  const backups =
    config.backup &&
    database.adminUrl &&
    startBackups(
      {
        ...config.backup,
        adminUrl: database.adminUrl,
        settings: config.sync
          ? { CLINICKEL_CLOUD_URL: config.sync.url, CLINICKEL_SYNC_KEY: config.sync.key }
          : {},
      },
      logger,
    );

  void stopRequested.then((signal) => {
    logger.info('server stopping', { signal });
    setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
    const stopped = new Promise((resolve) => server.close(resolve));
    stopSync.abort();
    Promise.all([stopped, secure?.close(), sync?.stop(), backups && backups.stop()]).then(() => {
      database.close().then(
        () => process.exit(0),
        (error: unknown) => {
          logger.error('database did not close', describeError(error));
          process.exit(1);
        },
      );
    });
  });
}

await start();
