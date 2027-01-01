/** The connected medicine database, indexed once and offered only where it may be. */
import type { DrugCatalogue } from '@clinickel/adapters';
import type { Medicine, ReferenceCatalogue } from '@clinickel/contracts';
import { createMedicineIndex, medicineKey, type Actor, type MedicineIndex } from '@clinickel/core';
import { DEMO_CLINIC_ID } from '@clinickel/db';

export interface Reference {
  catalogue: ReferenceCatalogue;
  index: MedicineIndex;
  keys: ReadonlySet<string>;
}

export type ReferenceFor = (actor: Actor) => Promise<Reference | null>;

async function load(source: DrugCatalogue): Promise<Reference> {
  const medicines = (await source.medicines()).map((entry): Medicine => ({
    ...entry,
    source: 'reference',
  }));
  return {
    catalogue: { name: source.name, demonstration: source.demonstration },
    index: createMedicineIndex(medicines),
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
