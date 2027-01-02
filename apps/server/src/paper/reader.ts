/** The connected page reader, offered only where it may be. */
import type { PageReader } from '@clinickel/adapters';
import type { ReaderState } from '@clinickel/contracts';
import { DEMO_CLINIC_ID } from '@clinickel/db';

export type ReaderFor = (clinicId: string) => PageReader | undefined;

// Invented writing never reaches a clinic treating people, whatever the server was given.
export const readerFor =
  (reader: PageReader | undefined): ReaderFor =>
  (clinicId) =>
    reader?.demonstration && clinicId !== DEMO_CLINIC_ID ? undefined : reader;

export const readerState = (reader: PageReader | undefined): ReaderState => {
  if (!reader) return 'not_set_up';
  return reader.demonstration ? 'demonstration' : 'ready';
};
