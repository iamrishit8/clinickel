/** The connected medicine database, indexed once and offered only where it may be. */
import type { DrugCatalogue, DrugSafetyData } from '@clinickel/adapters';
import type { Medicine, ReferenceCatalogue } from '@clinickel/contracts';
import {
  createMedicineIndex,
  createNameIndex,
  medicineKey,
  type Actor,
  type MedicineIndex,
  type NameIndex,
} from '@clinickel/core';
import { DEMO_CLINIC_ID } from '@clinickel/db';

export interface Reference {
  catalogue: ReferenceCatalogue;
  index: MedicineIndex;
  names: NameIndex;
  keys: ReadonlySet<string>;
  /** Each brand with everything ever in it, for reading a name typed as free text. */
  brands: { brand: string; salts: string[] }[];
  safety: DrugSafetyData;
}

export type ReferenceFor = (actor: Actor) => Promise<Reference | null>;

async function load(source: DrugCatalogue): Promise<Reference> {
  const medicines = (await source.medicines()).map((entry): Medicine => ({
    ...entry,
    source: 'reference',
  }));
  const brands = new Map<string, Set<string>>();
  for (const { brand, salts } of medicines) {
    if (!brand) continue;
    const inIt = brands.get(brand) ?? new Set();
    for (const salt of salts) inIt.add(salt.name);
    brands.set(brand, inIt);
  }
  return {
    brands: [...brands].map(([brand, salts]) => ({ brand, salts: [...salts] })),
    safety: await source.safety(),
    catalogue: { name: source.name, demonstration: source.demonstration },
    index: createMedicineIndex(medicines),
    names: createNameIndex(medicines),
    keys: new Set(medicines.map(medicineKey)),
  };
}

export function referenceFor(source: DrugCatalogue | undefined): ReferenceFor {
  let loaded: Promise<Reference> | undefined;
  return async (actor) => {
    // Invented medicines never reach a clinic treating people, whatever the server was given.
    if (!source || (source.demonstration && actor.clinicId !== DEMO_CLINIC_ID)) return null;
    loaded ??= load(source).catch((error: unknown) => {
      loaded = undefined;
      throw error;
    });
    return loaded;
  };
}
