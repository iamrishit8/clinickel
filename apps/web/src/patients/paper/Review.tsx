/**
 * The photo beside what was read from it. The doctor corrects the draft against the paper, ticks
 * what they have checked, and adds the whole of it to today's note and prescription at once.
 */
import type { DraftField, DraftMedicine, MedicineMatching, PaperDraft } from '@clinickel/contracts';
import { NOTE_SECTIONS, type NoteSection } from '@clinickel/contracts';
import { describeSalts, reviewKeys, todayInIndia, type OfferedOption } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, SelectField, TextField } from '@clinickel/ui';
import { useRef, useState, type ReactNode } from 'react';
import { MedicineSearch } from '../../medicines/MedicineSearch.tsx';
import { CatalogueMatch } from './CatalogueMatch.tsx';
import { PagePhoto, type Mark } from './PagePhoto.tsx';
import {
  asReview,
  LINE_PARTS,
  openProblems,
  type MedicineItem,
  type ReviewState,
  type TextItem,
} from './reviewState.ts';

/** "Dose 2": the parts of the draft are told apart by their place in it. */
const numbered = (what: string, number: number) => `${what} ${String(number)}`;

/** Every field that has a place on the page, in the order of the screen. */
function marksOf(draft: PaperDraft, label: (key: string) => string): Mark[] {
  const marks: Mark[] = [];
  const add = (key: string, field: DraftField | null) => {
    if (!field?.region) return;
    const doubtful = field.confidence !== 'high';
    marks.push({ key, label: label(key), region: field.region, doubtful });
  };
  add('date', draft.date);
  for (const section of NOTE_SECTIONS) {
    draft[section].forEach((field, index) => add(`${section}.${String(index)}`, field));
  }
  draft.vitals.forEach((field, index) => add(`vitals.${String(index)}`, field));
  draft.medicines.forEach((medicine, index) => {
    const at = `medicines.${String(index)}`;
    for (const field of [medicine.name, medicine.strength, medicine.form]) {
      add(`${at}.medicine`, field);
    }
    for (const part of LINE_PARTS) add(`${at}.${part}`, medicine[part]);
  });
  add('followUp', draft.followUp);
  return marks;
}

export function Review({
  draft,
  demonstration,
  matches,
  databaseSearched,
  image,
  page,
  state,
  onChange,
  saving,
  failure,
  unsent,
  onAdd,
}: {
  draft: PaperDraft;
  demonstration: boolean;
  matches: MedicineMatching[];
  databaseSearched: boolean;
  image: string;
  page: { name: string; width: number; height: number };
  state: ReviewState;
  onChange: (state: ReviewState) => void;
  saving: boolean;
  /** Why the last attempt to add did not. */
  failure: string | undefined;
  /** Today's note or prescription has changes still on this device. */
  unsent: boolean;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  const words = t.clinical.paper;
  const check = words.check;
  const [active, setActive] = useState<string>();
  const fields = useRef<HTMLDivElement>(null);

  const problems = openProblems(draft, state);
  const required = new Set(reviewKeys(draft, asReview(state), Object.keys(state.learnt)));
  const ticked = new Set(state.confirmed);

  function labelOf(key: string): string {
    if (key === 'date') return words.readDate;
    if (key === 'followUp') return words.followUp;
    if (key === 'missed') return check.missedLabel;
    if (key === 'complete') return check.completeLabel;
    const [list = '', number, part] = key.split('.');
    const at = Number(number) + 1;
    if (list === 'vitals') return numbered(words.vitals, at);
    if (list !== 'medicines') return numbered(t.clinical.sections[list as NoteSection], at);
    const what = part === 'medicine' ? 'name' : (part as keyof DraftMedicine);
    return numbered(words.medicine[what], at);
  }

  const focus = (key: string) => {
    setActive(key);
    const field = fields.current?.querySelector(`[data-field="${key}"]`);
    field?.querySelector<HTMLElement>('input, select')?.focus();
    field?.scrollIntoView({ block: 'center' });
  };

  const untick = (key: string) => state.confirmed.filter((one) => one !== key);

  function add() {
    const [first] = problems.keys();
    if (first === undefined) return onAdd();
    onChange({ ...state, tried: true });
    focus(first);
  }

  function tick(key: string) {
    if (!required.has(key)) return null;
    return (
      <Checkbox
        label={check.checked}
        aria-label={check.checkedNamed(labelOf(key))}
        checked={ticked.has(key)}
        onChange={(event) =>
          onChange({
            ...state,
            confirmed: event.target.checked ? [...untick(key), key] : untick(key),
          })
        }
      />
    );
  }

  /** What the reader made of it, and what is still wanted here. */
  function said(key: string, read: DraftField | null, now: string) {
    const problem = problems.get(key);
    return (
      <p className="flex flex-wrap gap-x-2">
        <span className={read && read.confidence !== 'high' ? 'text-warning' : 'text-muted'}>
          {read ? words.confidence[read.confidence] : check.notRead}
        </span>
        {read?.text && read.text !== now && (
          <span className="ck-user-text text-muted">{check.readAs(read.text)}</span>
        )}
        {state.learnt[key] === now && <span className="text-warning">{check.learnt}</span>}
        {state.tried && problem && <span className="text-danger">{check.problems[problem]}</span>}
      </p>
    );
  }

  const row = (key: string, children: ReactNode) => (
    <div key={key} data-field={key} className="flex flex-col" onFocus={() => setActive(key)}>
      {children}
    </div>
  );

  function textItem(
    key: string,
    item: TextItem,
    read: DraftField,
    onItem: (item: TextItem) => void,
  ) {
    const label = labelOf(key);
    return row(
      key,
      <>
        {item.keep ? (
          <TextField
            label={label}
            value={item.text}
            onChange={(event) => onItem({ ...item, text: event.target.value })}
          />
        ) : (
          <p className="text-muted">{check.leftOut(label)}</p>
        )}
        {item.keep && said(key, read, item.text)}
        <div className="flex flex-wrap items-center gap-x-4">
          {item.keep && tick(key)}
          <Button
            variant="quiet"
            aria-label={check[item.keep ? 'leaveOutNamed' : 'putBackNamed'](label)}
            onClick={() => onItem({ ...item, keep: !item.keep })}
          >
            {check[item.keep ? 'leaveOut' : 'putBack']}
          </Button>
        </div>
      </>,
    );
  }

  function setMedicine(index: number, item: MedicineItem, changed?: string) {
    onChange({
      ...state,
      medicines: state.medicines.map((one, at) => (at === index ? item : one)),
      // A tick is for what was on screen when it was given.
      confirmed: changed ? untick(changed) : state.confirmed,
    });
  }

  const empty =
    !draft.date &&
    !draft.followUp &&
    [draft.vitals, draft.medicines, ...NOTE_SECTIONS.map((section) => draft[section])].every(
      (items) => items.length === 0,
    );
  const otherDate = draft.date?.text;

  return (
    <div className="flex flex-col gap-3 md:grid md:grid-cols-2 md:items-start">
      <PagePhoto
        image={image}
        alt={words.pageOf(page.name)}
        width={page.width}
        height={page.height}
        marks={marksOf(draft, labelOf)}
        active={active}
        onPick={focus}
      />
      <div ref={fields} className="flex min-w-0 flex-col gap-4">
        <p className="text-warning">{words.draftWarning}</p>
        {demonstration && <p className="text-warning">{words.demonstration}</p>}
        {draft.missed && (
          <div data-field="missed">
            <p className="text-warning">{words.missed}</p>
            {tick('missed')}
            {state.tried && problems.has('missed') && (
              <p className="text-danger">{check.problems.unticked}</p>
            )}
          </div>
        )}
        {empty && <p>{words.nothingRead}</p>}
        {otherDate &&
          row(
            'date',
            <p tabIndex={0} className="text-warning">
              {check.paperDate(otherDate)}
            </p>,
          )}

        {NOTE_SECTIONS.map((section) =>
          draft[section].length === 0 ? null : (
            <section
              key={section}
              aria-label={t.clinical.sections[section]}
              className="flex flex-col gap-2"
            >
              <h3 className="font-medium">{t.clinical.sections[section]}</h3>
              {draft[section].map((read, index) => {
                const item = state.note[section][index];
                return (
                  item &&
                  textItem(`${section}.${String(index)}`, item, read, (next) =>
                    onChange({
                      ...state,
                      note: {
                        ...state.note,
                        [section]: state.note[section].map((one, at) =>
                          at === index ? next : one,
                        ),
                      },
                      confirmed: untick(`${section}.${String(index)}`),
                    }),
                  )
                );
              })}
            </section>
          ),
        )}

        {draft.vitals.length > 0 && (
          <section aria-label={words.vitals} className="flex flex-col gap-1">
            <h3 className="font-medium">{words.vitals}</h3>
            <p className="text-muted">{check.vitalsNotAdded}</p>
            <ul>
              {draft.vitals.map((field, index) => (
                <li
                  key={index}
                  data-field={`vitals.${String(index)}`}
                  onFocus={() => setActive(`vitals.${String(index)}`)}
                  tabIndex={0}
                  className="flex flex-wrap gap-x-2"
                >
                  <span className="ck-user-text">{field.text}</span>
                  <span className={field.confidence === 'high' ? 'text-muted' : 'text-warning'}>
                    {words.confidence[field.confidence]}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {draft.medicines.length > 0 && (
          <section aria-label={words.medicines} className="flex flex-col gap-2">
            <h3 className="font-medium">{words.medicines}</h3>
            {!databaseSearched && <p className="text-warning">{words.match.ownListOnly}</p>}
            <ol aria-label={words.medicines} className="flex flex-col gap-4">
              {draft.medicines.map((read, index) => {
                const item = state.medicines[index];
                if (!item) return null;
                return (
                  <li key={item.id} className="border-l-2 border-border pl-2">
                    <Medicine
                      number={index + 1}
                      read={read}
                      matching={matches[index]}
                      item={item}
                      onItem={(next, part) =>
                        setMedicine(index, next, part && `medicines.${String(index)}.${part}`)
                      }
                      row={(part, children) =>
                        row(
                          `medicines.${String(index)}.${part}`,
                          <>
                            {children}
                            {said(
                              `medicines.${String(index)}.${part}`,
                              part === 'medicine' ? read.name : read[part],
                              part === 'medicine' ? read.name.text : item[part],
                            )}
                            {tick(`medicines.${String(index)}.${part}`)}
                          </>,
                        )
                      }
                    />
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {draft.followUp && state.followUp && (
          <section aria-label={words.followUp} className="flex flex-col gap-2">
            <h3 className="font-medium">{words.followUp}</h3>
            {textItem('followUp', state.followUp, draft.followUp, (next) =>
              onChange({ ...state, followUp: next, confirmed: untick('followUp') }),
            )}
          </section>
        )}

        <div className="flex flex-col items-start gap-2 border-t border-border pt-3">
          <div data-field="complete">
            <p>{check.complete(draft.medicines.length)}</p>
            {tick('complete')}
            {state.tried && problems.has('complete') && (
              <p className="text-danger">{check.problems.unticked}</p>
            )}
          </div>
          <p>{check.goesTo(todayInIndia(new Date()))}</p>
          <p role="status" className={problems.size > 0 ? 'text-warning' : 'text-muted'}>
            {check.left(problems.size)}
          </p>
          {failure && (
            <p role="alert" className="text-danger">
              {failure}
            </p>
          )}
          {unsent && <p className="text-warning">{check.unsent}</p>}
          <Button variant="primary" pending={saving} disabled={unsent} onClick={add}>
            {check.add}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function Medicine({
  number,
  read,
  matching,
  item,
  onItem,
  row,
  writtenAs,
  spoken = false,
}: {
  number: number;
  read: DraftMedicine;
  matching: MedicineMatching | undefined;
  item: MedicineItem;
  /** `changed` names the part whose tick no longer stands. */
  onItem: (item: MedicineItem, changed?: 'medicine' | (typeof LINE_PARTS)[number]) => void;
  row: (part: 'medicine' | (typeof LINE_PARTS)[number], children: ReactNode) => ReactNode;
  /** What to call the name, strength and form as they were taken in; by default, as read. */
  writtenAs?: (text: string) => string;
  spoken?: boolean;
}) {
  const { t } = useI18n();
  const words = t.clinical.paper;
  const check = words.check;
  const [searching, setSearching] = useState(false);
  const name = numbered(words.medicine.name, number);

  if (!item.keep) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted">{check.leftOut(name)}</p>
        <Button
          variant="quiet"
          aria-label={check.putBackNamed(name)}
          onClick={() => onItem({ ...item, keep: true })}
        >
          {check.putBack}
        </Button>
      </div>
    );
  }

  const labelled = ({ brand, salts, form }: OfferedOption) =>
    [brand ?? describeSalts(salts), form && t.medicines.forms[form]].filter(Boolean).join(' · ');
  const choose = (option: OfferedOption) => {
    const options = [...item.options.filter((one) => one.value !== option.value), option];
    onItem({ ...item, options, chosen: option.value }, 'medicine');
    setSearching(false);
  };
  const chosen = item.options.find((option) => option.value === item.chosen);
  const written = [read.name, read.strength, read.form]
    .flatMap((field) => field?.text || [])
    .join(' ');

  return (
    <div className="flex flex-col gap-2">
      {row(
        'medicine',
        <>
          {written && <p className="ck-user-text">{(writtenAs ?? check.written)(written)}</p>}
          <SelectField
            label={name}
            placeholder={check.choose}
            value={item.chosen}
            options={item.options.map((option) => ({
              value: option.value,
              label:
                option.value === 'written' ? check.asWritten(labelled(option)) : labelled(option),
            }))}
            onChange={(event) => onItem({ ...item, chosen: event.target.value }, 'medicine')}
          />
          {chosen && chosen.salts.length > 0 && (
            <p className="ck-user-text text-muted">{describeSalts(chosen.salts)}</p>
          )}
          {matching && <CatalogueMatch matching={matching} spoken={spoken} />}
          <Button
            variant="quiet"
            className="self-start"
            aria-expanded={searching}
            aria-label={check.searchNamed(name)}
            onClick={() => setSearching(!searching)}
          >
            {check.search}
          </Button>
          {searching && (
            <MedicineSearch
              onPick={({ id, brand, salts, form }) => choose({ value: id, brand, salts, form })}
              onTyped={(brand) => choose({ value: 'typed', brand, salts: [], form: null })}
            />
          )}
        </>,
      )}
      {LINE_PARTS.map((part) =>
        part === 'instructions' && !read.instructions && !item.instructions ? null : (
          <div key={part}>
            {row(
              part,
              <TextField
                label={numbered(words.medicine[part], number)}
                value={item[part]}
                onChange={(event) => onItem({ ...item, [part]: event.target.value }, part)}
              />,
            )}
          </div>
        ),
      )}
      <Button
        variant="quiet"
        className="self-start"
        aria-label={check.leaveOutNamed(name)}
        onClick={() => onItem({ ...item, keep: false })}
      >
        {check.leaveOut}
      </Button>
    </div>
  );
}
