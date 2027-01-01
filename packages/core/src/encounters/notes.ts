/**
 * Rules of visit notes. A save carries what the doctor saw and what they made of it, so that only
 * their own changes are written and nothing changed elsewhere is overwritten unseen.
 */
import { NOTE_SECTIONS, type NoteSection, type NoteText } from '@clinickel/contracts';

export { NOTE_SECTIONS };

export const emptyNote = (): NoteText => ({
  complaints: '',
  examination: '',
  diagnosis: '',
  plan: '',
});

export const sameNote = (a: NoteText, b: NoteText) =>
  NOTE_SECTIONS.every((section) => a[section] === b[section]);

/** What a save writes over `current`, and the sections someone else has changed meanwhile. */
export function noteChanges(current: NoteText, seen: NoteText, note: NoteText) {
  const changed: NoteSection[] = [];
  const conflicts: NoteSection[] = [];
  for (const section of NOTE_SECTIONS) {
    if (note[section] === seen[section] || note[section] === current[section]) continue;
    (current[section] === seen[section] ? changed : conflicts).push(section);
  }
  return { changed, conflicts };
}

/** What was typed, laid over what is saved now: sections left alone take the saved text. */
export function rebaseNote(base: NoteText, text: NoteText, saved: NoteText): NoteText {
  const result = { ...saved };
  for (const section of NOTE_SECTIONS) {
    if (text[section] !== base[section]) result[section] = text[section];
  }
  return result;
}

/**
 * A note is written on the day of the visit. The next day is still allowed, for one finished late
 * or sent late; anything older stays as it is.
 */
export function noteStillOpen(date: string, today: string) {
  const days = (Date.parse(today) - Date.parse(date)) / 86_400_000;
  return days === 0 || days === 1;
}
