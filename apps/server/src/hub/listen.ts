/** The hub's HTTPS listener. It follows the computer's addresses as the router changes them. */
import { createServer, type Server } from 'node:https';
import { serve } from '@hono/node-server';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';
import type { LocalTls } from './access.ts';
import { hubNames, type HubNames } from './network.ts';
import { loadCertificates } from './store.ts';

const CHECK_EVERY_MS = 60_000;

export interface SecureListener extends LocalTls {
  start(fetch: Parameters<typeof serve>[0]['fetch']): Promise<void>;
  /** Picks up a new address or renews the certificate. Runs on a timer once started. */
  refresh(): Promise<void>;
  close(): Promise<void>;
}

export async function createSecureListener({
  dataDir,
  host,
  port,
  logger,
  names = hubNames,
}: {
  dataDir: string;
  host: string;
  port: number;
  logger: Logger;
  names?: () => HubNames;
}): Promise<SecureListener> {
  let current = names();
  let certificates = await loadCertificates(dataDir, current);
  let server: Server | undefined;
  let listeningOn = port;
  let timer: NodeJS.Timeout | undefined;

  const refresh = async () => {
    const found = names();
    const loaded = await loadCertificates(dataDir, found);
    current = found;
    if (loaded.server.certificate === certificates.server.certificate) return;
    certificates = loaded;
    server?.setSecureContext({ key: loaded.server.key, cert: loaded.server.certificate });
    logger.info('hub certificate renewed');
  };

  return {
    authorityCertificate: certificates.authority.certificate,
    port: () => listeningOn,
    names: () => current,
    refresh,
    start: (fetch) =>
      new Promise((resolve, reject) => {
        server = serve(
          {
            fetch,
            hostname: host,
            port,
            createServer,
            serverOptions: {
              key: certificates.server.key,
              cert: certificates.server.certificate,
            },
          },
          (info) => {
            listeningOn = info.port;
            timer = setInterval(() => {
              refresh().catch((error: unknown) =>
                logger.error('hub certificate not renewed', describeError(error)),
              );
            }, CHECK_EVERY_MS);
            timer.unref();
            resolve();
          },
        ) as Server;
        server.once('error', reject);
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(timer);
        if (!server) return resolve();
        server.close(() => resolve());
      }),
  };
}
