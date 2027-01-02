/**
 * Reading the writing on a photo. Asking is saved with an event; the job it queues calls the
 * reader outside any transaction and keeps the answer. With no internet the request waits.
 */
import { ReaderError } from '@clinickel/adapters';
import { askReadingInput, type PageReading, type PaperDraft } from '@clinickel/contracts';
import {
  AppError,
  CLINICAL_PERMISSIONS as may,
  newId,
  READING_FAILURES,
  tidyReading,
  type ReadingFailure,
} from '@clinickel/core';
import {
  findPaperPage,
  findReadingRequest,
  insertPaperReading,
  insertReadingRequest,
  latestReadings,
  paperReviewsFor,
  readingsOf,
  type Database,
  type ReadingRequest,
  type ReadJob,
} from '@clinickel/db';
import { z } from 'zod';
import type { Logger } from '../logger.ts';
import { defineCommand, execute, staffOf } from '../pipeline/command.ts';
import type { EventHandlers } from '../pipeline/outbox.ts';
import { describeError } from '../redact.ts';
import type { ReaderFor } from './reader.ts';

const ASKED = 'paper.read_asked';
/** A request still waiting after this long is queued again if the doctor asks again. */
const ASK_AGAIN_MS = 10 * 60_000;
/** A page not read within this time is given up; the doctor can ask again. */
const GIVE_UP_MS = 3 * 24 * 60 * 60_000;

/** As it is kept: without what the draft's medicines may be. */
type Kept =
  | Exclude<PageReading, { status: 'read' }>
  | { status: 'read'; demonstration: boolean; draft: PaperDraft };

export function readingOf(request: ReadingRequest | undefined): Kept {
  if (!request) return { status: 'none' };
  const read = request.outcomes.findLast((one) => one.draft);
  if (read?.draft) {
    return { status: 'read', demonstration: read.demonstration, draft: read.draft };
  }
  const why = request.outcomes.at(-1)?.failure;
  return why ? { status: 'failed', why } : { status: 'waiting' };
}

export const askReading = (readers: ReaderFor) =>
  defineCommand({
    permission: may.writeNotes,
    input: askReadingInput,
    async run({ tx, actor, input }) {
      const page = await findPaperPage(tx, input.id);
      if (!page) throw new AppError('not_found', 'That page was not found.');
      if ((await paperReviewsFor(tx, [page.id])).has(page.id)) {
        throw new AppError('conflict', 'That page has been dealt with.');
      }
      if (!readers(actor.clinicId)) {
        throw new AppError('conflict', 'Reading photos is not set up on this server.');
      }
      const earlier = (await latestReadings(tx, [page.id])).get(page.id);
      const { status } = readingOf(earlier);
      let requestId = status === 'failed' ? undefined : earlier?.id;
      const stale = earlier && Date.now() - earlier.createdAt.getTime() > ASK_AGAIN_MS;
      const queue = !requestId || (status === 'waiting' && stale);
      if (!requestId) {
        requestId = newId();
        await insertReadingRequest(tx, {
          id: requestId,
          clinicId: actor.clinicId,
          pageId: page.id,
          membershipId: staffOf(actor).staffId,
        });
      }
      return {
        result: null,
        audit: [{ entityType: 'paper_page', entityId: page.patientId, after: { pageId: page.id } }],
        events: queue ? [{ type: ASKED, payload: { requestId } }] : [],
      };
    },
  });

const asked = z.object({ requestId: z.uuid() });

export const paperEvents = (database: Database): EventHandlers => ({
  [ASKED]: [
    async (tx, event) => {
      const { requestId } = asked.parse(event.payload);
      await database.jobs.enqueueRead(tx, { clinicId: event.clinicId, requestId });
    },
  ],
});

const outcome = z.strictObject({
  requestId: z.uuid(),
  model: z.string().nullable(),
  demonstration: z.boolean(),
  draft: z.custom<PaperDraft>().nullable(),
  failure: z.enum(READING_FAILURES).nullable(),
});

const keepOutcome = defineCommand({
  permission: may.recordReading,
  input: outcome,
  async run({ tx, actor, input }) {
    const request = await findReadingRequest(tx, input.requestId);
    const page = request && (await findPaperPage(tx, request.pageId));
    if (!page) throw new Error('No such request');
    // A second job for the same request, or a draft that arrived from elsewhere meanwhile.
    const done = (await readingsOf(tx, input.requestId)).some((one) => one.draft);
    if (!done) await insertPaperReading(tx, { ...input, clinicId: actor.clinicId });
    return {
      result: null,
      // The draft itself is in the ledger; the audit log holds no clinical text.
      audit: [
        {
          entityType: 'paper_page',
          entityId: page.patientId,
          after: { pageId: page.id, model: input.model, failure: input.failure },
        },
      ],
    };
  },
});

interface Deps {
  database: Database;
  readers: ReaderFor;
  logger: Logger;
}

/** Rejects while the reader cannot be reached, so that the job is tried again. */
export async function readPageJob(
  { database, readers, logger }: Deps,
  { clinicId, requestId }: ReadJob,
): Promise<void> {
  try {
    const waiting = await database.withTenant(clinicId, async (tx) => {
      const request = await findReadingRequest(tx, requestId);
      if (!request || (await readingsOf(tx, requestId)).length) return undefined;
      const page = await findPaperPage(tx, request.pageId);
      return page && { page, since: request.createdAt };
    });
    if (!waiting) return;

    const reader = readers(clinicId);
    const keep = (draft: PaperDraft | null, failure: ReadingFailure | null) =>
      execute(database, keepOutcome, {
        actor: { kind: 'system', clinicId },
        input: {
          requestId,
          model: reader?.model ?? null,
          demonstration: reader?.demonstration ?? false,
          draft,
          failure,
        },
      });
    const expired = Date.now() - waiting.since.getTime() > GIVE_UP_MS;
    if (expired) return void (await keep(null, 'gave_up'));
    // Set up later, perhaps: the job waits as it would for the internet.
    if (!reader) throw new Error('No reader');

    const { image, width, height } = waiting.page;
    let draft: PaperDraft;
    try {
      draft = tidyReading(await reader.read({ image, width, height }), { width, height });
    } catch (error) {
      if (!(error instanceof ReaderError) || error.failure === 'unreachable') throw error;
      logger.warn('page not read', { failure: error.failure });
      return void (await keep(null, error.failure));
    }
    await keep(draft, null);
  } catch (error) {
    logger.warn('background job failed', { job: 'read', ...describeError(error) });
    // The queue stores what is thrown, and errors may quote what was written.
    // eslint-disable-next-line preserve-caught-error -- a cause would be stored too
    throw new Error('Page not read');
  }
}
