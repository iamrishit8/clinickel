import { NOTE_SECTIONS, type NoteText } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';

/** A note to read: the sections that have something in them. */
export function NoteLines({ text }: { text: NoteText }) {
  const words = useI18n().t.clinical;
  return (
    <dl className="flex flex-col gap-1">
      {NOTE_SECTIONS.filter((section) => text[section].trim()).map((section) => (
        <div key={section}>
          <dt className="text-muted">{words.sections[section]}</dt>
          <dd className="ck-user-text whitespace-pre-wrap">{text[section]}</dd>
        </div>
      ))}
    </dl>
  );
}
