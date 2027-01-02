/**
 * Writing out a doctor's recording. That it is leaving is recorded first, then the speech service
 * is called outside any transaction. Neither the sound nor the words are kept on the server.
 */
import { TranscriberError, type SpokenReader, type Transcriber } from '@clinickel/adapters';
import { transcribeClipInput, type DictationState, type Transcript } from '@clinickel/contracts';
import { AppError, CLINICAL_PERMISSIONS as may } from '@clinickel/core';
import { DEMO_CLINIC_ID, findPatient, type Database } from '@clinickel/db';
import { z } from 'zod';
import { defineCommand, defineQuery, execute, type Request } from '../pipeline/command.ts';
import { parseInput } from '../validate.ts';
import { offeredReader } from './medicines.ts';

// Invented words never reach a clinic treating people, whatever the server was given.
const offeredTo = (transcriber: Transcriber | undefined, clinicId: string) =>
  transcriber?.demonstration && clinicId !== DEMO_CLINIC_ID ? undefined : transcriber;

const stateOf = (offered: { demonstration: boolean } | undefined): DictationState['state'] =>
  !offered ? 'not_set_up' : offered.demonstration ? 'demonstration' : 'ready';

export const dictationState = (transcriber: Transcriber | undefined, reader?: SpokenReader) =>
  defineQuery({
    permission: may.dictate,
    input: z.strictObject({}),
    run({ actor }) {
      const result: DictationState = {
        state: stateOf(offeredTo(transcriber, actor.clinicId)),
        medicines: stateOf(offeredReader(reader, actor.clinicId)),
      };
      return Promise.resolve({ result: { ...result }, viewed: [] });
    },
  });

const recordSending = defineCommand({
  permission: may.dictate,
  input: transcribeClipInput,
  async run({ tx, input }) {
    if (!(await findPatient(tx, input.patientId))) {
      throw new AppError('not_found', 'That patient was not found.');
    }
    return { result: null, audit: [{ entityType: 'clinical_note', entityId: input.patientId }] };
  },
});

export async function transcribeClip(
  database: Database,
  transcriber: Transcriber | undefined,
  request: Request,
): Promise<Transcript> {
  await execute(database, recordSending, request);
  const offered = offeredTo(transcriber, request.actor.clinicId);
  if (!offered) throw new AppError('conflict', 'Dictation is not set up on this server.');
  const { audio, type } = parseInput(transcribeClipInput, request.input);
  try {
    const bytes = new Uint8Array(Buffer.from(audio, 'base64'));
    const text = await offered.transcribe({ audio: bytes, type });
    return { text, demonstration: offered.demonstration };
  } catch (thrown) {
    if (!(thrown instanceof TranscriberError)) throw thrown;
    if (thrown.failure === 'unreachable') {
      throw new AppError('unavailable', 'The speech service cannot be reached.');
    }
    throw new AppError('conflict', 'The speech service could not write this out.');
  }
}
