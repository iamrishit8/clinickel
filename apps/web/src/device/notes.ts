/** Visit notes on the device. Sections are saved apart, so a clash is settled section by section. */
import type { NoteText } from '@clinickel/contracts';
import { NOTE_SECTIONS, rebaseNote, sameNote } from '@clinickel/core';
import { draftsOf } from './drafts.ts';

export const notes = draftsOf<NoteText>({
  table: (store) => store.db.notes,
  path: '/api/clinical/save-note',
  body: (seen, note) => ({ seen, note }),
  same: sameNote,
  rebase(base, text, saved) {
    // Sections not touched here take the saved text.
    const next = { ...base };
    for (const section of NOTE_SECTIONS) {
      if (text[section] === base[section]) next[section] = saved[section];
    }
    return { base: next, text: rebaseNote(base, text, saved) };
  },
});
