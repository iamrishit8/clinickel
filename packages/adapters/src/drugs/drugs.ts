/** A medicine database kept by someone outside the clinic. */
export interface DrugEntry {
  /** Stable within the database. */
  id: string;
  brand: string | null;
  salts: { name: string; strength: string }[];
  /** One of the catalogue's forms. */
  form:
    | 'tablet'
    | 'capsule'
    | 'syrup'
    | 'suspension'
    | 'drops'
    | 'injection'
    | 'inhaler'
    | 'nasal_spray'
    | 'cream'
    | 'ointment'
    | 'gel'
    | 'lotion'
    | 'powder'
    | 'solution'
    | 'suppository'
    | 'other';
}

export type DrugSeverity = 'severe' | 'moderate' | 'minor';

/** What the database says about safety. Interaction sides name a salt or a class. */
export interface DrugSafetyData {
  /** The date the database was last brought up to date (`YYYY-MM-DD`). */
  updatedOn: string;
  salts: { name: string; aliases?: string[]; classes: string[] }[];
  classes: { name: string; aliases?: string[]; duplicates?: boolean; allergyGroup?: boolean }[];
  interactions: { between: [string, string]; severity: DrugSeverity; note: string }[];
  crossAllergies: { allergy: string; takes: string; severity: DrugSeverity; note: string }[];
}

export interface DrugCatalogue {
  name: string;
  /** Invented data, which must never be offered to a clinic treating people. */
  demonstration: boolean;
  medicines(): Promise<readonly DrugEntry[]>;
  safety(): Promise<DrugSafetyData>;
}
