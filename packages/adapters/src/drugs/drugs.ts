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

export interface DrugCatalogue {
  name: string;
  /** Invented data, which must never be offered to a clinic treating people. */
  demonstration: boolean;
  medicines(): Promise<readonly DrugEntry[]>;
}
