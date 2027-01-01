import { PATIENT_LANGUAGES, type AuditEntry } from '@clinickel/contracts';
import type { Messages } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Table } from '@clinickel/ui';
import { changesBetween, type Change } from './changes.ts';

/** The words for a key, or the key itself for one added since these words were written. */
export const wordFor = (words: Record<string, string>, key: string) =>
  Object.hasOwn(words, key) ? (words[key] ?? key) : key;

function show(t: Messages, names: Record<string, string>, field: string, value: unknown): string {
  const words = t.activity;
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? words.yes : words.no;
  if (Array.isArray(value)) return value.map((one) => show(t, names, field, one)).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  if (field === 'roles') return wordFor(t.roles, text);
  if (field === 'sex') return wordFor(t.patients.sexes, text);
  if (field === 'preferredLanguage') return wordFor(PATIENT_LANGUAGES, text);
  if (field === 'purpose') return wordFor(t.consent.purposes, text);
  if (field === 'kind' && text !== 'no_known_allergies') {
    return Object.hasOwn(t.clinical.kinds, text)
      ? t.clinical.kinds[text as keyof typeof t.clinical.kinds].title
      : text;
  }
  if (field === 'kind') return t.clinical.noneKnown;
  if (field === 'endedReason') return text === 'mistake' ? t.clinical.mistake : words.stopped;
  if (field === 'decision') return wordFor(t.consent.decisions, text);
  if (field === 'agreedHow') return wordFor(t.consent.methods, text);
  if (field === 'guardianRelation') return wordFor(t.consent.relations, text);
  if (field === 'toldIn' || field === 'noticeLanguage') return wordFor(PATIENT_LANGUAGES, text);
  if (field === 'method') return wordFor(words.methods, text);
  if (field === 'branches' && text === 'all') return words.all;
  return names[text] ?? text;
}

/** What was recorded, folded away until asked for. */
export function EntryDetails({
  entry,
  names,
}: {
  entry: AuditEntry;
  names: Record<string, string>;
}) {
  const { t } = useI18n();
  const words = t.activity;
  if (entry.hidden) return <p className="text-muted">{words.hidden}</p>;
  const rows = changesBetween(entry.before, entry.after);
  if (rows.length === 0) return null;

  const column = (key: 'before' | 'after') => ({
    key,
    header: words[key],
    cell: (row: Change) => show(t, names, row.field, row[key]),
  });
  return (
    <details>
      <summary className="min-h-control cursor-pointer content-center underline">
        {words.details}
      </summary>
      <Table
        caption={words.details}
        hideCaption
        columns={[
          { key: 'field', header: words.field, cell: (row) => wordFor(words.fields, row.field) },
          ...(entry.before === null ? [] : [column('before')]),
          ...(entry.after === null ? [] : [column('after')]),
        ]}
        rows={rows}
        rowKey={(row) => row.field}
      />
    </details>
  );
}
