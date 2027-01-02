/**
 * Which medicine of the catalogue a line read from paper may be. Nothing is guessed: a name that
 * was not read matches nothing, a name that only resembles one is never suggested, and what the
 * doctor usually writes settles only what the paper left open.
 */
import type {
  DraftMedicine,
  MatchCandidate,
  MatchDoubt,
  Medicine,
  MedicineForm,
  MedicineMatching,
} from '@clinickel/contracts';
import { medicineKey } from '../prescribing/medicine.ts';
import { isShortFor, writtenKey, type LearntMedicine } from './learning.ts';
import { allowedErrors, distances } from '../prescribing/search.ts';

const MAX_OTHERS = 5;
const MAX_LOOK_ALIKES = 4;

/** As written before a name, or in the place for the form. Liquids taken by spoon go together. */
const FORM_WORDS: Record<string, MedicineForm[]> = {
  t: ['tablet'],
  tab: ['tablet'],
  tabs: ['tablet'],
  tablet: ['tablet'],
  cap: ['capsule'],
  caps: ['capsule'],
  capsule: ['capsule'],
  syp: ['syrup', 'suspension'],
  syr: ['syrup', 'suspension'],
  syrup: ['syrup', 'suspension'],
  susp: ['suspension', 'syrup'],
  suspension: ['suspension', 'syrup'],
  drop: ['drops'],
  drops: ['drops'],
  inj: ['injection'],
  injection: ['injection'],
  inh: ['inhaler'],
  inhaler: ['inhaler'],
  spray: ['nasal_spray'],
  'nasal spray': ['nasal_spray'],
  cr: ['cream'],
  cream: ['cream'],
  oint: ['ointment'],
  ointment: ['ointment'],
  gel: ['gel'],
  lotion: ['lotion'],
  powder: ['powder'],
  sachet: ['powder'],
  soln: ['solution'],
  solution: ['solution'],
  supp: ['suppository'],
  suppository: ['suppository'],
};

const formsOf = (written: string): MedicineForm[] | undefined =>
  FORM_WORDS[written.toLowerCase().replace(/\./g, '').trim()];

/** Letters and figures only, so that `Levzen-M` and `levzen m` are one name. */
const joined = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');

const FIGURES_AT_END = /\s+(\d[\d.,/+]*\s*(?:mg|mcg|µg|g|iu|%|ml)?)$/i;

/**
 * `Tab. Febrinil 650` is a form, a name and a strength, unless the catalogue has a name that
 * ends in those figures.
 */
function partsOfName(written: string, known: (key: string) => boolean) {
  let name = written.trim();
  let forms: MedicineForm[] | undefined;
  const first = /^([a-z]+)[.\s]+(?=\S)/i.exec(name);
  const firstForms = first?.[1] ? formsOf(first[1]) : undefined;
  if (first && firstForms) {
    forms = firstForms;
    name = name.slice(first[0].length);
  }
  const figures = FIGURES_AT_END.exec(name);
  if (!figures || known(joined(name))) return { name, forms, strength: '' };
  return { name: name.slice(0, figures.index), forms, strength: figures[1] ?? '' };
}

interface Amount {
  figure: number;
  /** Weights in milligrams, whatever they were written in. */
  value: number;
  unit: 'mass' | 'iu' | '%' | null;
}

const WEIGHTS: Record<string, number> = { g: 1000, mg: 1, mcg: 0.001, µg: 0.001 };

/** The amounts in a strength, leaving out what they are measured per, as in `/5 ml`. */
function amountsOf(strength: string): Amount[] {
  const text = strength
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/\/\s*[\d.]*\s*(ml|puff|spray|dose)\b/g, '');
  return [...text.matchAll(/(\d*\.?\d+)\s*(mcg|µg|mg|g|iu|%)?/g)].map(([, digits, unit]) => {
    const figure = Number(digits);
    const weight = unit ? WEIGHTS[unit] : undefined;
    return {
      figure,
      value: Number((figure * (weight ?? 1)).toFixed(6)),
      unit: weight ? 'mass' : unit === 'iu' || unit === '%' ? unit : null,
    };
  });
}

/** With no unit written, the figure must be the one the catalogue prints. */
const sameAmount = (written: Amount, held: Amount) =>
  written.unit === null
    ? written.figure === held.figure
    : written.unit === held.unit && written.value === held.value;

const byValue = (a: Amount, b: Amount) => a.value - b.value;

function strengthFit(written: string, { salts }: Medicine): 'same' | 'total' | 'no' {
  const per = salts.map((salt) => /\/\s*(\d+)\s*ml/i.exec(salt.strength)?.[1]).find(Boolean);
  // `250/5` on paper is 250 mg in 5 ml.
  const text = per ? written.replace(new RegExp(`/\\s*${per}(?![\\d.])`), '') : written;
  const wanted = amountsOf(text).sort(byValue);
  const held = salts.flatMap((salt) => amountsOf(salt.strength)).sort(byValue);
  if (
    wanted.length === held.length &&
    wanted.every((amount, i) => held[i] && sameAmount(amount, held[i]))
  ) {
    return 'same';
  }
  // Combinations are often written by their total, as 625 for 500 and 125.
  const [only] = wanted;
  const first = held[0];
  if (wanted.length === 1 && only && first && held.length > 1) {
    const sum = (key: 'figure' | 'value') => held.reduce((total, one) => total + one[key], 0);
    if (held.every((one) => one.unit === first.unit)) {
      const total = { figure: sum('figure'), value: sum('value'), unit: first.unit };
      if (sameAmount(only, total)) return 'total';
    }
  }
  return 'no';
}

/** Roughly how a name sounds, for names spelt unlike that are said alike. */
const sound = (name: string) =>
  name
    .replace(/ph/g, 'f')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[ck]|q/g, 'k')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/th/g, 't')
    .replace(/(.)\1+/g, '$1');

function resembles(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  // A longer name that starts or ends with a shorter one: `Moxilin CV`, `Levocetirizine`.
  if (short.length >= 5 && (long.startsWith(short) || long.endsWith(short))) return true;
  const allowed = allowedErrors(short.length);
  if (long.length - short.length <= allowed && distances(short, long).whole <= allowed) return true;
  return sound(a) === sound(b);
}

interface Name {
  /** As shown. */
  name: string;
  brand: boolean;
  medicines: Medicine[];
}

/** Worth building once for a large catalogue: every name it goes by. */
export type NameIndex = ReadonlyMap<string, Name>;

export function createNameIndex(medicines: readonly Medicine[]): NameIndex {
  const names = new Map<string, Name>();
  const add = (name: string, brand: boolean, medicine: Medicine) => {
    const key = joined(name);
    if (!key) return;
    const known = names.get(key) ?? { name, brand, medicines: [] };
    names.set(key, known);
    known.medicines.push(medicine);
  };
  for (const medicine of medicines) {
    if (medicine.brand) add(medicine.brand, true, medicine);
    const salts = medicine.salts.map((salt) => salt.name);
    add(salts.join(' + '), false, medicine);
    const other = [...salts].reverse().join(' + ');
    if (salts.length === 2) add(other, false, medicine);
  }
  return names;
}

const NOTHING = (doubt: MatchDoubt): MedicineMatching => ({
  suggested: null,
  others: [],
  doubts: [doubt],
  lookAlikes: [],
});

const unique = (medicines: readonly Medicine[]) => {
  const found = new Map<string, Medicine>();
  for (const medicine of medicines) {
    const key = medicineKey(medicine);
    if (!found.has(key)) found.set(key, medicine);
  }
  return [...found.values()];
};

export interface MatchContext {
  /** The clinic's own list first, then the medicine database. */
  catalogues: readonly NameIndex[];
  /** `medicineKey` to how often the asking doctor has prescribed it for an adult. */
  prescribed: ReadonlyMap<string, number>;
  /** An adult of known age. Habit chooses nothing for anyone else. */
  adult: boolean;
  /** What this doctor chose before for the same writing. */
  learnt?: ReadonlyMap<string, LearntMedicine>;
}

/**
 * The doctor's earlier choice for this very writing, where the paper does not speak against it:
 * never another brand for one written out, another strength or form, or, with the strength not
 * written, anything for a child.
 */
function learntFor(line: DraftMedicine, context: MatchContext): Medicine | undefined {
  const learnt = context.learnt?.get(writtenKey(line));
  if (!learnt) return undefined;
  const all = context.catalogues.flatMap((catalogue) => [...catalogue]);
  const medicine = all
    .flatMap(([, name]) => name.medicines)
    .find((one) => medicineKey(one) === learnt.medicine);
  if (!medicine) return undefined;

  const parts = partsOfName(line.name.text, (key) =>
    context.catalogues.some((catalogue) => catalogue.has(key)),
  );
  const written = joined(parts.name);
  const salts = medicine.salts.map((salt) => salt.name);
  const named = [medicine.brand, ...salts, salts.join(' ')].filter((name) => name !== null);
  const exact = all.filter(([key]) => key === written).flatMap(([, name]) => name.medicines);
  const bears = exact.length
    ? exact.some((one) => medicineKey(one) === learnt.medicine)
    : named.some((name) => resembles(written, joined(name)) || isShortFor(parts.name, name));
  if (!bears) return undefined;

  const formText = line.form?.text ?? '';
  const forms = formText ? formsOf(formText) : parts.forms;
  if (forms && !forms.includes(medicine.form)) return undefined;
  const strength = line.strength ? line.strength.text : parts.strength;
  if (line.strength && !amountsOf(strength).length) return undefined;
  if (strength) return strengthFit(strength, medicine) === 'no' ? undefined : medicine;
  const hasStrength = medicine.salts.some((salt) => salt.strength);
  return !hasStrength || (context.adult && learnt.adult) ? medicine : undefined;
}

export function matchMedicine(line: DraftMedicine, context: MatchContext): MedicineMatching {
  const matching = matchWritten(line, context);
  const medicine = learntFor(line, context);
  const { suggested, others, doubts, lookAlikes } = matching;
  if (!medicine || (suggested && medicineKey(suggested.medicine) === medicineKey(medicine))) {
    return matching;
  }
  const chosen = { medicine, times: context.prescribed.get(medicineKey(medicine)) ?? 0 };
  const rest = [...(suggested ? [suggested] : []), ...others].filter(
    (one) => medicineKey(one.medicine) !== medicineKey(medicine),
  );
  return {
    suggested: chosen,
    others: rest.slice(0, MAX_OTHERS),
    doubts: [...doubts.filter((doubt) => doubt !== 'not_found'), 'learnt'],
    lookAlikes,
  };
}

function matchWritten(
  line: DraftMedicine,
  { catalogues, prescribed, adult }: MatchContext,
): MedicineMatching {
  if (line.name.confidence === 'unreadable' || !line.name.text) return NOTHING('name_unread');
  const parts = partsOfName(line.name.text, (key) =>
    catalogues.some((catalogue) => catalogue.has(key)),
  );
  const written = joined(parts.name);
  if (!written) return NOTHING('name_unread');

  const doubts = new Set<MatchDoubt>();
  const all = catalogues.flatMap((catalogue) => [...catalogue]);
  const same = all.filter(([key]) => key === written).map(([, name]) => name);
  // Only when no name is this one: names like it, or that it begins.
  const near = same.length
    ? []
    : all
        .filter(
          ([key]) => (written.length >= 4 && key.startsWith(written)) || resembles(written, key),
        )
        .map(([, name]) => name);
  const names = same.length ? same : near;
  if (names.length === 0) return NOTHING('not_found');
  if (!same.length) doubts.add('name_differs');

  let pool = unique(names.flatMap((name) => name.medicines));
  if (same.length && !same.some((name) => name.brand)) {
    // Written by what is in it: the entry with no brand is that, and a brand is a choice.
    const plain = pool.filter((medicine) => !medicine.brand);
    if (plain.length) pool = plain;
    else doubts.add('generic_written');
  }

  const lookAlikes = new Map<string, string>();
  for (const [key, name] of all) {
    if (key === written || !resembles(written, key)) continue;
    // Its own salts are no other medicine.
    if (
      name.medicines.every((one) => pool.some((ours) => medicineKey(ours) === medicineKey(one)))
    ) {
      continue;
    }
    lookAlikes.set(key, name.name);
  }
  if (lookAlikes.size) doubts.add('look_alike');

  let fits = pool;
  /** The paper says something the catalogue does not bear out: nothing is suggested. */
  let contradicted = !same.length;

  const formText = line.form?.text ?? '';
  const forms = formText ? formsOf(formText) : parts.forms;
  if (line.form && !forms) doubts.add('form_unread');
  if (forms) {
    const ofForm = fits.filter((medicine) => forms.includes(medicine.form));
    if (ofForm.length) fits = ofForm;
    else {
      doubts.add('form_differs');
      contradicted = true;
    }
  }

  const strength = line.strength ? line.strength.text : parts.strength;
  if (line.strength && !amountsOf(strength).length) {
    doubts.add('strength_unread');
    contradicted = true;
  } else if (strength) {
    const graded = fits.map((medicine) => ({ medicine, fit: strengthFit(strength, medicine) }));
    const exact = graded.filter(({ fit }) => fit === 'same');
    const found = exact.length ? exact : graded.filter(({ fit }) => fit === 'total');
    if (found.length) {
      fits = found.map(({ medicine }) => medicine);
      if (!exact.length) doubts.add('strength_total');
    } else {
      doubts.add('strength_differs');
      contradicted = true;
    }
  } else if (fits.some((medicine) => medicine.salts.some((salt) => salt.strength))) {
    doubts.add('strength_not_written');
  }

  const candidate = (medicine: Medicine): MatchCandidate => ({
    medicine,
    times: prescribed.get(medicineKey(medicine)) ?? 0,
  });
  // Stable, so the clinic's own entry stays ahead among equals.
  const byHabit = (medicines: Medicine[]) =>
    medicines.map(candidate).sort((a, b) => b.times - a.times);

  const ranked = byHabit(fits);
  const [first, second] = ranked;
  let suggested: MatchCandidate | null = null;
  if (!contradicted && first) {
    if (!second) suggested = first;
    else {
      doubts.add('several');
      if (adult && first.times > second.times) suggested = first;
    }
  }

  const read = [line.name, line.strength, line.form];
  if (read.some((field) => field && field.confidence !== 'high')) doubts.add('unsure_reading');

  // Beside a suggestion, only what also fits: a syrup is no alternative to a tablet as written.
  const rest = suggested ? [] : byHabit(pool.filter((medicine) => !fits.includes(medicine)));
  return {
    suggested,
    others: [...ranked, ...rest].filter((one) => one !== suggested).slice(0, MAX_OTHERS),
    doubts: [...doubts],
    lookAlikes: [...lookAlikes.values()].slice(0, MAX_LOOK_ALIKES),
  };
}
