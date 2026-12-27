import { collection, deleteField, doc, getDocsFromServer, limit, query, runTransaction, Timestamp } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import {
  MATERIAL_ORDER_UNIT_DETAILS,
  materialCatalogueItemFields,
  parseMaterialCatalogueCsv,
  starterCollectionShouldSeed,
} from '@/lib/canonical'
import { STARTER_MATERIAL_CATALOGUE_CSV } from '@/lib/materials/starter/starterCatalogueCsv'
import { STARTER_CATALOGUE_BATCHES_PATH, starterCatalogueBatchesSaved } from '@/lib/materials/starterCatalogueProgress'
import type { MaterialCatalogItem, MaterialUnit } from '@/types'

export const STARTER_CATALOGUE_FILENAME = 'material_catalogue_starter.csv'
/** 2: rulebook 1.48.0 order units, cleaned starter list (scripts/materials/build-starter-catalogue.ts). */
export const STARTER_CATALOGUE_VERSION = 2
const SEED_BATCH_SIZE = 400

/** The built-in starter list as the CSV people download (1.48.0 columns). */
export function starterCatalogueCsv(): string {
  return STARTER_MATERIAL_CATALOGUE_CSV
}

/** The starter list as catalogue items, read with the rulebook CSV reader (`parseMaterialCatalogueCsv`). */
export function starterCatalogueItems(
  createdByUserId: string,
  createdByName: string,
  createdAt = new Date()
): MaterialCatalogItem[] {
  return parseMaterialCatalogueCsv(STARTER_MATERIAL_CATALOGUE_CSV).rows.map((row) => ({
    id: row.id,
    name: row.name,
    brand: row.brand,
    productCode: row.productCode || undefined,
    // The old unit with the nearest old meaning (the writer derives it again from the order unit).
    defaultUnit: MATERIAL_ORDER_UNIT_DETAILS[row.orderUnit].legacyUnit as MaterialUnit,
    orderUnit: row.orderUnit,
    contentAmount: row.contentAmount ?? undefined,
    contentMeasure: row.contentMeasure ?? undefined,
    size: row.size || undefined,
    category: row.category || 'Other',
    createdAt,
    createdByUserId,
    createdByName,
  }))
}

/** The stored shape of one starter item (`materialCatalogueItemFields`, the same writer as every catalogue save). */
export function starterCataloguePayload(item: MaterialCatalogItem): Record<string, unknown> {
  return materialCatalogueItemFields({
    id: item.id,
    name: item.name,
    brand: item.brand,
    productCode: item.productCode ?? null,
    orderUnit: item.orderUnit,
    contentAmount: item.contentAmount ?? null,
    contentMeasure: item.contentMeasure ?? null,
    size: item.size ?? null,
    category: item.category,
    createdAt: Timestamp.fromDate(item.createdAt),
    createdByUserId: item.createdByUserId,
    createdByName: item.createdByName,
  })
}

/**
 * Writes the starter catalogue into organizations/{orgId}/materialCatalogue for a new organisation.
 * Rulebook §1 (`starterCollectionShouldSeed`): only when the collection is empty — it never overwrites or adds to a
 * catalogue that has a row. Failures must not block org create.
 *
 * Every batch is saved together with how many have arrived (`starterCatalogueProgress`), so when the browser leaves
 * half way (the payment page), the same call with `finishOnly` goes on after the last one that arrived. A batch is
 * never sent twice, by two tabs either: nothing an admin changed or deleted meanwhile comes back.
 */
export async function seedStarterMaterialCatalogue(input: {
  organizationId: string
  createdByUserId: string
  createdByName: string
  /** Only for a company whose list was started: any other is left as it is. */
  finishOnly?: boolean
}): Promise<{ seeded: number; skipped: boolean }> {
  const db = getFirebaseDb()
  const company = doc(db, 'organizations', input.organizationId)
  const ref = collection(db, 'organizations', input.organizationId, 'materialCatalogue')
  const existing = await getDocsFromServer(query(ref, limit(1)))
  const items = starterCatalogueItems(input.createdByUserId, input.createdByName)

  /** Saves the next batch; 0 when there is none, or when the list is not ours to fill. */
  const saveNextBatch = () =>
    runTransaction(db, async (transaction) => {
      const stored = (await transaction.get(company)).data()
      const started = starterCatalogueBatchesSaved(stored)
      if (started === null && (input.finishOnly || stored?.starterMaterialCatalogueVersion != null)) return 0
      const saved = started ?? 0
      if (saved === 0 && !starterCollectionShouldSeed(existing.docs.length)) {
        // Somebody's own items were first: the list stays theirs, and nobody looks again.
        if (started !== null) transaction.update(company, { [STARTER_CATALOGUE_BATCHES_PATH]: deleteField() })
        return 0
      }
      const next = (saved + 1) * SEED_BATCH_SIZE
      const batch = items.slice(saved * SEED_BATCH_SIZE, next)
      for (const item of batch) {
        transaction.set(doc(db, 'organizations', input.organizationId, 'materialCatalogue', item.id), starterCataloguePayload(item))
      }
      transaction.update(
        company,
        next < items.length
          ? { [STARTER_CATALOGUE_BATCHES_PATH]: saved + 1 }
          : {
              [STARTER_CATALOGUE_BATCHES_PATH]: deleteField(),
              starterMaterialCatalogueVersion: STARTER_CATALOGUE_VERSION,
              updatedAt: Timestamp.now(),
            }
      )
      return batch.length
    })

  let seeded = 0
  for (let saved = await saveNextBatch(); saved > 0; saved = await saveNextBatch()) seeded += saved
  return { seeded, skipped: seeded === 0 }
}
