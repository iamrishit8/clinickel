/**
 * What was read from a page, to compare with the paper. Every item says how sure the reader was;
 * what it could not read is shown as blank.
 */
import type { DraftField, DraftMedicine, MedicineMatching, PaperDraft } from '@clinickel/contracts';
import { NOTE_SECTIONS } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { CatalogueMatch } from './CatalogueMatch.tsx';

const PARTS = [
  'name',
  'strength',
  'form',
  'dose',
  'frequency',
  'duration',
  'instructions',
] as const satisfies readonly (keyof DraftMedicine)[];

function Read({ field, label }: { field: DraftField; label?: string }) {
  const { t } = useI18n();
  const doubt = field.confidence !== 'high';
  return (
    <li className="flex flex-wrap items-baseline gap-x-2">
      {label && <span className="text-muted">{label}</span>}
      {field.text && <span className="ck-user-text font-medium">{field.text}</span>}
      <span className={doubt ? 'text-warning' : 'text-muted'}>
        {t.clinical.paper.confidence[field.confidence]}
      </span>
    </li>
  );
}

function Group({ title, fields }: { title: string; fields: DraftField[] }) {
  if (fields.length === 0) return null;
  return (
    <div>
      <h4 className="font-medium">{title}</h4>
      <ul aria-label={title}>
        {fields.map((field, index) => (
          <Read key={index} field={field} />
        ))}
      </ul>
    </div>
  );
}

export function ReadingDraft({
  draft,
  demonstration,
  matches,
  databaseSearched,
}: {
  draft: PaperDraft;
  demonstration: boolean;
  matches: MedicineMatching[];
  databaseSearched: boolean;
}) {
  const { t } = useI18n();
  const words = t.clinical.paper;
  const { date, vitals, medicines, followUp } = draft;
  const empty =
    !date &&
    !followUp &&
    [vitals, medicines, ...NOTE_SECTIONS.map((section) => draft[section])].every(
      (items) => items.length === 0,
    );
  return (
    <section
      aria-label={words.draft}
      className="flex w-full flex-col gap-2 rounded-md border border-border p-3"
    >
      <h3 className="font-medium">{words.draft}</h3>
      <p className="text-warning">{words.draftWarning}</p>
      {demonstration && <p className="text-warning">{words.demonstration}</p>}
      {draft.missed && <p className="text-warning">{words.missed}</p>}
      {empty && <p>{words.nothingRead}</p>}
      <Group title={words.readDate} fields={date ? [date] : []} />
      {NOTE_SECTIONS.map((section) => (
        <Group key={section} title={t.clinical.sections[section]} fields={draft[section]} />
      ))}
      <Group title={words.vitals} fields={vitals} />
      {medicines.length > 0 && (
        <div>
          <h4 className="font-medium">{words.medicines}</h4>
          {!databaseSearched && <p className="text-warning">{words.match.ownListOnly}</p>}
          <ol aria-label={words.medicines} className="flex flex-col gap-2">
            {medicines.map((medicine, index) => (
              <li key={index} className="border-l-2 border-border pl-2">
                <ul>
                  {PARTS.map((part) => {
                    const field = medicine[part];
                    return field && <Read key={part} field={field} label={words.medicine[part]} />;
                  })}
                </ul>
                {matches[index] && <CatalogueMatch matching={matches[index]} />}
              </li>
            ))}
          </ol>
        </div>
      )}
      <Group title={words.followUp} fields={followUp ? [followUp] : []} />
    </section>
  );
}
