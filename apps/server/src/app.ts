import { randomUUID } from 'node:crypto';
import { AppError } from '@clinickel/core';
import type {
  DrugCatalogue,
  PageReader,
  SpokenReader,
  Transcriber,
  Sms,
  SmsSimulator,
  UpiGateway,
  WhatsAppSimulator,
} from '@clinickel/adapters';
import type { Database } from '@clinickel/db';
import { Hono } from 'hono';
import {
  MAX_CLIP_BODY,
  MAX_LOGO_URL_LENGTH,
  MAX_INK_BODY,
  MAX_PAGE_BODY,
  MAX_PHONE_BODY,
  MAX_REVIEW_BODY,
} from '@clinickel/contracts';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import pkg from '../package.json' with { type: 'json' };
import { auditRoutes } from './audit/routes.ts';
import { authRoutes } from './auth/routes.ts';
import type { Auth } from './auth/service.ts';
import type { ServerConfig } from './config.ts';
import type { HubMachine } from './hub/machine.ts';
import { toErrorResponse } from './error-response.ts';
import { connectRoutes, encryptedOrLocal, type LocalTls } from './hub/access.ts';
import { healthRoutes, type HealthCheck } from './health.ts';
import { identityRoutes } from './identity/routes.ts';
import { clinicalRoutes } from './encounters/routes.ts';
import { billingRoutes } from './billing/routes.ts';
import { certificateRoutes } from './certificates/routes.ts';
import { insuranceRoutes } from './insurance/routes.ts';
import { vitalsRoutes } from './vitals/routes.ts';
import { consentRoutes } from './consent/routes.ts';
import { prescriptionRoutes } from './prescribing/prescription-routes.ts';
import { medicineRoutes } from './prescribing/routes.ts';
import { patientRoutes } from './patients/routes.ts';
import { appointmentRoutes } from './appointments/routes.ts';
import { queueRoutes } from './queue/routes.ts';
import { screenRoutes } from './queue/screen-routes.ts';
import { scheduleRoutes } from './schedule/routes.ts';
import { createPhoneProof } from './visit/phone.ts';
import { whatsAppSimulatorRoutes } from './whatsapp/simulator-routes.ts';
import { siteRoutes, visitRoutes } from './visit/routes.ts';
import { hubRoutes } from './sync/hub-routes.ts';
import { readerFor } from './paper/reader.ts';
import { dictationRoutes } from './dictation/routes.ts';
import { paperRoutes } from './paper/routes.ts';
import { referenceFor } from './prescribing/reference.ts';
import { MAX_SYNC_BODY, syncRoutes } from './sync/routes.ts';
import { webFiles } from './web.ts';
import type { Logger } from './logger.ts';
import { describeError } from './redact.ts';

export type AppEnv = { Variables: { requestId: string } };

export interface AppOptions {
  config: ServerConfig;
  logger: Logger;
  healthChecks?: HealthCheck[];
  healthTimeoutMs?: number;
  /** The built staff app, served to clinic devices. */
  webDir?: string;
  /** Sign-in and the API behind it. Absent only in tests of the server itself. */
  api?: { database: Database; auth: Auth };
  /** For development with invented people only: shows the messages the simulator holds. */
  smsInbox?: SmsSimulator;
  /** For development with invented people only: the patient's side of the WhatsApp simulator. */
  whatsappSimulator?: WhatsAppSimulator;
  /** The hub's HTTPS listener. With it, clinic data is refused to other devices over HTTP. */
  localTls?: LocalTls;
  /**
   * Serves the public pages' API to anyone. The cloud does; a hub only with demo data, standing in
   * for the cloud, as patients cannot reach a hub.
   */
  publicPages?: { sms: Sms };
  /** The payment gateway. Without one, UPI money is recorded as to be verified. */
  upi?: UpiGateway;
  /** The hub computer's facts, for the owner's screen. Absent in the cloud. */
  hubMachine?: HubMachine;
  /** The connected medicine database. Without one, only a clinic's own medicines are listed. */
  drugs?: DrugCatalogue;
  /** The connected reader of photographed pages. Without one, photos are only kept. */
  pageReader?: PageReader;
  /** The connected speech service. Without one, there is no dictation. */
  transcriber?: Transcriber;
  spokenReader?: SpokenReader;
}

/** The staff app loads only its own files and talks only to the server that sent it. */
const CONTENT_SECURITY_POLICY = {
  defaultSrc: ["'self'"],
  // The build puts the smallest font files inside the stylesheet.
  fontSrc: ["'self'", 'data:'],
  imgSrc: ["'self'", 'data:'],
  objectSrc: ["'none'"],
  baseUri: ["'none'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
};

export function createApp({
  config,
  logger,
  healthChecks = [],
  healthTimeoutMs = 2000,
  webDir,
  api,
  smsInbox,
  whatsappSimulator,
  localTls,
  hubMachine,
  publicPages,
  drugs,
  upi,
  pageReader,
  transcriber,
  spokenReader,
}: AppOptions) {
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    const started = performance.now();
    // Always our own ID: a caller-supplied one could carry anything into the logs.
    const requestId = randomUUID();
    c.set('requestId', requestId);
    try {
      await next();
    } catch (thrown) {
      // Hono handles only Error instances; wrap anything else so it gets the same treatment.
      throw thrown instanceof Error ? thrown : new Error('Non-error thrown', { cause: thrown });
    }
    c.res.headers.set('x-request-id', requestId);
    // Nothing is cached unless the route says it may be.
    if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store');
    // The route pattern, never the URL: paths and queries can hold phone numbers and tokens.
    const route = routePath(c, -1);
    const quiet = route.startsWith('/health/') && c.res.status < 400;
    logger[quiet ? 'debug' : 'info']('request', {
      requestId,
      method: c.req.method,
      route,
      status: c.res.status,
      durationMs: Math.round(performance.now() - started),
    });
  });

  // HSTS only in the cloud: the hub is reached by local address, where it would lock devices out.
  app.use(
    secureHeaders({
      strictTransportSecurity: config.mode === 'cloud',
      contentSecurityPolicy: CONTENT_SECURITY_POLICY,
    }),
  );

  app.onError((error, c) => {
    const requestId = c.get('requestId');
    const { status, body } = toErrorResponse(error, requestId);
    if (status >= 500) logger.error('request failed', { requestId, ...describeError(error) });
    return c.json(body, status);
  });

  app.notFound((c) => {
    const { status, body } = toErrorResponse(
      new AppError('not_found', 'Not found.'),
      c.get('requestId'),
    );
    return c.json(body, status);
  });

  app.route(
    '/health',
    healthRoutes({
      mode: config.mode,
      version: pkg.version,
      logger,
      checks: healthChecks,
      timeoutMs: healthTimeoutMs,
    }),
  );

  if (localTls) {
    app.use('/api/*', encryptedOrLocal);
    app.route('/connect', connectRoutes(localTls));
  }

  if (api) {
    // Every write is small but a letterhead, which carries its logo, handwriting, a photo, a
    // recording, and what was read or dictated, which in Hindi is three bytes a character.
    const small = bodyLimit({ maxSize: 16 * 1024 });
    const withLogo = bodyLimit({ maxSize: MAX_LOGO_URL_LENGTH + 4 * 1024 });
    const ofInk = bodyLimit({ maxSize: MAX_INK_BODY });
    const ofPage = bodyLimit({ maxSize: MAX_PAGE_BODY });
    const ofClip = bodyLimit({ maxSize: MAX_CLIP_BODY });
    const ofReview = bodyLimit({ maxSize: MAX_REVIEW_BODY });
    const reviews = new Set([
      '/api/paper/use',
      '/api/dictation/medicines',
      '/api/dictation/add-medicines',
    ]);
    const ofSync = bodyLimit({ maxSize: MAX_SYNC_BODY });
    app.use('/api/*', (c, next) => {
      if (c.req.path === '/api/identity/set-letterhead') return withLogo(c, next);
      if (c.req.path === '/api/clinical/save-ink') return ofInk(c, next);
      if (c.req.path === '/api/paper/keep') return ofPage(c, next);
      if (c.req.path === '/api/dictation/transcribe') return ofClip(c, next);
      if (reviews.has(c.req.path)) return ofReview(c, next);
      // The demo's on-screen phone has a limit of its own, for the files it attaches.
      if (c.req.path.startsWith('/api/dev/whatsapp/')) return next();
      return (c.req.path.startsWith('/api/sync/') ? ofSync : small)(c, next);
    });
    // Only the cloud is synced to.
    if (config.mode === 'cloud') app.route('/api/sync', syncRoutes(api.database));
    app.route('/api/hubs', hubRoutes(api.database, api.auth, hubMachine));
    app.route('/api/auth', authRoutes(api.auth, config.mode === 'cloud'));
    app.route('/api/identity', identityRoutes(api.database, api.auth));
    app.route('/api/clinical', clinicalRoutes(api.database, api.auth));
    app.route(
      '/api/paper',
      paperRoutes(api.database, api.auth, readerFor(pageReader), referenceFor(drugs)),
    );
    app.route(
      '/api/dictation',
      dictationRoutes(api.database, api.auth, referenceFor(drugs), transcriber, spokenReader),
    );
    app.route('/api/vitals', vitalsRoutes(api.database, api.auth));
    app.route('/api/certificates', certificateRoutes(api.database, api.auth));
    app.route('/api/insurance', insuranceRoutes(api.database, api.auth));
    app.route(
      '/api/billing',
      billingRoutes(api.database, api.auth, config.mode === 'cloud' ? 'C' : 'H', upi),
    );
    app.route('/api/consent', consentRoutes(api.database, api.auth));
    app.route('/api/prescriptions', prescriptionRoutes(api.database, api.auth, drugs));
    app.route('/api/medicines', medicineRoutes(api.database, api.auth, drugs));
    app.route('/api/patients', patientRoutes(api.database, api.auth));
    app.route('/api/schedule', scheduleRoutes(api.database, api.auth));
    app.route('/api/appointments', appointmentRoutes(api.database, api.auth));
    app.route('/api/queue', queueRoutes(api.database, api.auth));
    app.route('/api/tv', screenRoutes(api.database));
    app.route('/api/audit', auditRoutes(api.database, api.auth));
    if (publicPages) {
      const phones = createPhoneProof({ database: api.database, sms: publicPages.sms, logger });
      app.route('/api/public', visitRoutes(api.database, phones));
    }
    // Where patients reach the pages: this server if it serves them, else the hub's cloud.
    const publicUrl = publicPages ? '' : (config.sync?.url.replace(/\/+$/, '') ?? null);
    app.route('/api/site', siteRoutes(api.auth, publicUrl));
  }
  if (smsInbox) app.get('/api/dev/messages', (c) => c.json(smsInbox.sent()));

  if (whatsappSimulator) {
    const path = '/api/dev/whatsapp';
    app.use(`${path}/*`, bodyLimit({ maxSize: MAX_PHONE_BODY }));
    app.route(path, whatsAppSimulatorRoutes(whatsappSimulator));
  }

  if (webDir) app.use('*', webFiles(webDir));

  return app;
}
