/** Handwriting on the device. Strokes are only added or rubbed out, so it never clashes. */
import { inkChanges, rebaseInk, sameInk, type InkStroke } from '@clinickel/core';
import { draftsOf } from './drafts.ts';

export const ink = draftsOf<InkStroke[]>({
  table: (store) => store.db.ink,
  path: '/api/clinical/save-ink',
  body: inkChanges,
  same: sameInk,
  rebase: (base, text, saved) => ({ base: [...saved], text: rebaseInk(base, text, saved) }),
});
