import {
  connectDatabase,
  migrateDatabase,
  seedDemoClinic,
  startLocalDatabase,
  type Database,
} from '@clinickel/db';
import type { ServerConfig } from './config.ts';
import type { Logger } from './logger.ts';
import { describeError } from './redact.ts';

/** Starts or reaches the database. `close` also stops the one we started. */
export async function openDatabase(config: ServerConfig, logger: Logger): Promise<Database> {
  const options = {
    onError: (error: Error) => logger.warn('database connection lost', describeError(error)),
  };
  let url: string;
  let stop = async () => {};
  if (config.database.kind === 'embedded') {
    const local = await startLocalDatabase(config.database);
    url = local.url;
    stop = local.stop;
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
      if (seeds.length > 0) logger.info('demo clinic seeded', { seeds });
    }
    return { ...connected, close };
  } catch (error) {
    await database?.close();
    await stop();
    throw error;
  }
}
