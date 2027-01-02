import {
  connectDatabase,
  migrateDatabase,
  seedDemoActivity,
  seedDemoClinic,
  startLocalDatabase,
  type Database,
} from '@clinickel/db';
import type { ServerConfig } from './config.ts';
import type { Logger } from './logger.ts';
import { describeError } from './redact.ts';

export interface OpenDatabase extends Database {
  /** The owning user of the database we started ourselves, for backups. */
  adminUrl: string | undefined;
}

/** Starts or reaches the database. `close` also stops the one we started. */
export async function openDatabase(config: ServerConfig, logger: Logger): Promise<OpenDatabase> {
  const options = {
    onError: (error: Error) => logger.warn('database connection lost', describeError(error)),
  };
  let url: string;
  let adminUrl: string | undefined;
  let stop = async () => {};
  if (config.database.kind === 'embedded') {
    const local = await startLocalDatabase(config.database);
    url = local.url;
    stop = local.stop;
    adminUrl = local.adminUrl;
  } else {
    url = config.database.url;
    if (config.database.adminUrl) await migrateDatabase(config.database.adminUrl);
  }

  let database: Database | undefined;
  try {
    const connected = await connectDatabase(url, options);
    database = connected;
    const close = async () => {
      await connected.close();
      await stop();
    };
    if (config.seedDemo) {
      const seeds = await seedDemoClinic(connected);
      if (config.demoActivity) seeds.push(...(await seedDemoActivity(connected)));
      if (seeds.length > 0) logger.info('demo clinic seeded', { seeds });
    }
    return { ...connected, close, adminUrl };
  } catch (error) {
    await database?.close();
    await stop();
    throw error;
  }
}
