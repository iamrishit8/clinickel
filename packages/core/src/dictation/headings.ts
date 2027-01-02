/**
 * Splitting what was dictated by the headings a doctor said. It only sorts words into sections for
 * the doctor to check: none are changed, and what has no heading is left for the doctor to place.
 */
import { NOTE_SECTIONS, type NoteSection } from '@clinickel/contracts';

export interface DictatedPart {
  /** Null where no heading was heard. */
  section: NoteSection | null;
  text: string;
}

const ENGLISH: Record<NoteSection, string> = {
  complaints: 'chief complaints?|complaints?',
  examination: 'on examination|examination',
  diagnosis: 'diagnosis',
  plan: 'plan|advice',
};
const HINDI: Record<NoteSection, string> = {
  complaints: 'शिकायत|कंप्लेंट|कम्प्लेंट',
  examination: 'जांच|जाँच|एग्जामिनेशन',
  diagnosis: 'निदान|डायग्नोसिस',
  plan: 'सलाह|प्लान|एडवाइस',
};
// A heading starts a sentence and is set off by punctuation, so "जांच करवाएं" is not one.
const heading = new RegExp(
  `(?<=^|[.!?।\\n]\\s*)(?:${NOTE_SECTIONS.map(
    (section) => `(?<${section}>${ENGLISH[section]}|${HINDI[section]})`,
  ).join('|')})\\s*[:,.।–-]\\s*`,
  'giu',
);

export function splitDictation(said: string): DictatedPart[] {
  const text = said.normalize('NFC').trim();
  const found = [...text.matchAll(heading)];
  const parts: DictatedPart[] = [
    { section: null, text: text.slice(0, found[0]?.index ?? text.length).trim() },
    ...found.map((match, index) => ({
      section: NOTE_SECTIONS.find((section) => match.groups?.[section]) ?? null,
      text: text.slice(match.index + match[0].length, found[index + 1]?.index).trim(),
    })),
  ];
  return parts.filter((part) => part.text !== '');
}
