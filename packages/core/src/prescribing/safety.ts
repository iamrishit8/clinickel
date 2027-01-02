/**
 * The safety check of a prescription: allergies, interactions and medicines given twice. It warns
 * on any evidence and clears nothing on a guess: whatever could not be identified is listed as not
 * checked, and an empty list of warnings means something only where that list is empty too.
 */
import type {
  NotChecked,
  PrescriptionLine,
  SafetyKind,
  SafetyOverride,
  SafetyReport,
  SafetySeverity,
  SafetyWarning,
} from '@clinickel/contracts';
import { describeSalts } from './medicine.ts';

export type { SafetyOverride };

/** Facts about medicines from a drug database. */
export interface SafetyKnowledge {
  /** The date the database was last brought up to date. */
  updatedOn: string;
  /** Every salt the database can speak for. */
  salts: readonly { name: string; aliases?: readonly string[]; classes: readonly string[] }[];
  classes: readonly {
    name: string;
    aliases?: readonly string[];
    /** Two different medicines of this class are usually one too many. */
    duplicates?: boolean;
    /** An allergy to one of the class is an allergy to all of it. */
    allergyGroup?: boolean;
  }[];
  /** Each side names a salt or a class. */
  interactions: readonly {
    between: readonly [string, string];
    severity: SafetySeverity;
    note: string;
  }[];
  /** Those allergic to the first class may react to the second. */
  crossAllergies: readonly {
    allergy: string;
    takes: string;
    severity: SafetySeverity;
    note: string;
  }[];
}

/** After this many days without an update a database is no longer taken at its word. */
export const STALE_AFTER_DAYS = 180;

export interface SafetyQuestion {
  /** The prescription's lines. */
  lines: readonly Pick<PrescriptionLine, 'id' | 'brand' | 'salts' | 'form'>[];
  /**
   * Current medicines: names typed on the patient's list, and those of signed prescriptions, whose
   * salts are known.
   */
  current: readonly (string | { name: string; salts: readonly string[] })[];
  allergies: { recorded: boolean; names: readonly string[] };
  /** Null where there is no drug database. */
  knowledge: SafetyKnowledge | null;
  /** The salts of each brand in the database. */
  brands: readonly { brand: string; salts: readonly string[] }[];
  today: string;
}

const plain = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}.%]+/gu, ' ')
    .trim();

/** Words that say how much or in what form, which are not part of a medicine's name. */
const AMOUNT =
  /^(\d+(\.\d+)?(mg|mcg|g|ml|iu|%)?|mg|mcg|g|ml|iu|tab|tablet|cap|capsule|syrup|syp|inj|injection)\.?$/;
const withoutAmounts = (text: string) =>
  text
    .split(' ')
    .filter((word) => !AMOUNT.test(word))
    .join(' ');

interface Meaning {
  salts: Set<string>;
  classes: Set<string>;
}

function lexiconOf({ knowledge, brands }: SafetyQuestion) {
  const terms = new Map<string, Meaning>();
  const add = (term: string, salts: readonly string[], classes: readonly string[]) => {
    const key = plain(term);
    if (!key) return;
    const meaning = terms.get(key) ?? { salts: new Set<string>(), classes: new Set<string>() };
    for (const salt of salts) meaning.salts.add(salt);
    for (const one of classes) meaning.classes.add(one);
    terms.set(key, meaning);
  };
  /** A salt's name in the database, whichever of its spellings was given. */
  const canonical = new Map<string, string>();
  const classesOf = new Map<string, readonly string[]>();
  for (const salt of knowledge?.salts ?? []) {
    const name = plain(salt.name);
    classesOf.set(name, salt.classes);
    for (const spelt of [salt.name, ...(salt.aliases ?? [])]) {
      canonical.set(plain(spelt), name);
      add(spelt, [name], []);
    }
  }
  for (const one of knowledge?.classes ?? []) {
    for (const spelt of [one.name, ...(one.aliases ?? [])]) add(spelt, [], [one.name]);
  }
  for (const { brand, salts } of brands) {
    add(
      brand,
      salts.map((salt) => canonical.get(plain(salt)) ?? plain(salt)),
      [],
    );
  }

  /** `exact` only where the whole of the text is a known name. */
  function resolve(text: string): Meaning & { exact: boolean } {
    const whole = plain(text);
    const known = terms.get(whole) ?? terms.get(withoutAmounts(whole));
    if (known) return { ...known, exact: true };
    // A name among other words is enough to warn, never to say it was checked.
    const found: Meaning & { exact: boolean } = {
      salts: new Set(),
      classes: new Set(),
      exact: false,
    };
    for (const [term, meaning] of terms) {
      if (!` ${whole} `.includes(` ${term} `)) continue;
      for (const salt of meaning.salts) found.salts.add(salt);
      for (const one of meaning.classes) found.classes.add(one);
    }
    return found;
  }
  return { resolve, canonical, classesOf };
}

/** A medicine the patient would be taking: a line, or one already on their list. */
interface Taken {
  line: string | null;
  name: string;
  /** What was written as its name, for matching where no salt is known. */
  written: string;
  salts: Set<string>;
  classes: Set<string>;
  /** Put on the skin, where a second of the same kind matters less. */
  applied: boolean;
}

const APPLIED = new Set(['cream', 'ointment', 'gel', 'lotion']);
const RANK: Record<SafetySeverity, number> = { severe: 0, moderate: 1, minor: 2 };
const shared = <T>(a: Iterable<T>, b: ReadonlySet<T>) => [...a].filter((one) => b.has(one));

export function checkSafety(
  question: SafetyQuestion,
): Pick<SafetyReport, 'warnings' | 'notChecked'> {
  const { knowledge, allergies } = question;
  const lexicon = lexiconOf(question);
  const notChecked: NotChecked[] = [];
  const warnings = new Map<string, SafetyWarning>();

  if (!knowledge) notChecked.push({ what: 'database_missing' });
  else if (
    (Date.parse(question.today) - Date.parse(knowledge.updatedOn)) / 86_400_000 >
    STALE_AFTER_DAYS
  ) {
    notChecked.push({ what: 'database_stale' });
  }

  const classesOfAll = (salts: Iterable<string>) =>
    new Set([...salts].flatMap((salt) => lexicon.classesOf.get(salt) ?? []));

  const lines = question.lines.map((line): Taken => {
    const name = line.brand ?? describeSalts(line.salts);
    let salts: Set<string>;
    let known: boolean;
    if (line.salts.length > 0) {
      const named = line.salts.map((salt) => plain(salt.name));
      salts = new Set(named.map((salt) => lexicon.canonical.get(salt) ?? salt));
      known = named.every((salt) => lexicon.canonical.has(salt));
    } else {
      // A typed name: what it seems to be is warned about, but its contents are not known.
      salts = lexicon.resolve(line.brand ?? '').salts;
      known = false;
    }
    if (!known && knowledge) notChecked.push({ what: 'medicine', name });
    return {
      line: line.id,
      name,
      written: plain(name),
      salts,
      classes: classesOfAll(salts),
      applied: line.form !== null && APPLIED.has(line.form),
    };
  });

  function ofSalts(salts: readonly string[]): Meaning & { exact: boolean } {
    const named = salts.map(plain);
    return {
      salts: new Set(named.map((salt) => lexicon.canonical.get(salt) ?? salt)),
      classes: new Set(),
      exact: named.every((salt) => lexicon.canonical.has(salt)),
    };
  }

  const current = question.current.map((one): Taken => {
    const name = typeof one === 'string' ? one : one.name;
    const meaning =
      typeof one === 'string' || one.salts.length === 0
        ? lexicon.resolve(name)
        : ofSalts(one.salts);
    if (!meaning.exact && knowledge) notChecked.push({ what: 'current_medicine', name });
    return {
      line: null,
      name,
      written: plain(name),
      salts: meaning.salts,
      classes: new Set([...meaning.classes, ...classesOfAll(meaning.salts)]),
      applied: false,
    };
  });

  function warn(
    kind: SafetyKind,
    severity: SafetySeverity,
    about: string[],
    involved: Taken[],
    note: string | null = null,
  ) {
    const ids = involved.flatMap((one) => (one.line ? [one.line] : [])).sort();
    const key = `${kind}:${about.map(plain).sort().join('+')}`;
    const medicines = involved.map((one) => one.name);
    const id = `${key}|${ids.join(',')}|${medicines.join(',')}`;
    const before = warnings.get(id);
    if (before && RANK[before.severity] <= RANK[severity]) return;
    warnings.set(id, { key, kind, severity, lines: ids, medicines, about, note });
  }

  if (!allergies.recorded) notChecked.push({ what: 'allergies_not_recorded' });
  for (const allergy of allergies.names) {
    const meaning = lexicon.resolve(allergy);
    if (!meaning.exact && knowledge) notChecked.push({ what: 'allergy', name: allergy });
    const written = plain(allergy);
    const groups = new Set(
      (knowledge?.classes ?? []).filter((one) => one.allergyGroup).map((one) => one.name),
    );
    const allergicClasses = new Set([
      ...meaning.classes,
      ...[...classesOfAll(meaning.salts)].filter((one) => groups.has(one)),
    ]);
    for (const taken of [...lines, ...current]) {
      // What is already being taken is shown, but is not this prescription's to explain.
      const most = (severity: SafetySeverity) =>
        taken.line || severity !== 'severe' ? severity : 'moderate';
      const direct =
        taken.written === written ||
        taken.salts.has(written) ||
        shared(taken.salts, meaning.salts).length > 0 ||
        shared(taken.classes, allergicClasses).length > 0;
      if (direct) warn('allergy', most('severe'), [allergy], [taken]);
      for (const cross of knowledge?.crossAllergies ?? []) {
        if (direct || !allergicClasses.has(cross.allergy) || !taken.classes.has(cross.takes)) {
          continue;
        }
        warn('allergy', most(cross.severity), [allergy], [taken], cross.note);
      }
    }
  }

  const has = (taken: Taken, side: string) =>
    taken.salts.has(plain(side)) || taken.classes.has(side);

  lines.forEach((one, index) => {
    for (const other of [...lines.slice(index + 1), ...current]) {
      const pair = [one, other];
      const onSkin = one.applied || other.applied;
      // Already on the list is most often the same course carried on.
      const twice: SafetySeverity = onSkin ? 'minor' : other.line ? 'severe' : 'moderate';
      const same = shared(one.salts, other.salts);
      if (same.length > 0) warn('duplicate', twice, same, pair);
      else if (one.written === other.written) warn('duplicate', twice, [one.name], pair);
      for (const group of knowledge?.classes ?? []) {
        if (!group.duplicates || !one.classes.has(group.name) || !other.classes.has(group.name)) {
          continue;
        }
        // The same salt twice has been said already.
        if (same.some((salt) => lexicon.classesOf.get(salt)?.includes(group.name))) continue;
        warn('duplicate', onSkin ? 'minor' : 'moderate', [group.name], pair);
      }
      for (const rule of knowledge?.interactions ?? []) {
        const [a, b] = rule.between;
        if ((has(one, a) && has(other, b)) || (has(one, b) && has(other, a))) {
          warn('interaction', rule.severity, [a, b], pair, rule.note);
        }
      }
    }
  });

  return {
    warnings: [...warnings.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity]),
    notChecked,
  };
}

const sameLines = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The reason given for this warning, if it was given for these very lines. */
export const overrideFor = (
  warning: Pick<SafetyWarning, 'key' | 'lines'>,
  overrides: readonly SafetyOverride[] = [],
) => overrides.find((one) => one.key === warning.key && sameLines(one.lines, warning.lines));

/** Only a severe warning must have a reason: asking for one everywhere teaches typing anything. */
export const needsReason = (warning: Pick<SafetyWarning, 'severity'>) =>
  warning.severity === 'severe';

/** The warnings a prescription may not be signed with as it stands. */
export const unexplained = (
  warnings: readonly SafetyWarning[],
  overrides: readonly SafetyOverride[] = [],
) => warnings.filter((one) => needsReason(one) && !overrideFor(one, overrides));
