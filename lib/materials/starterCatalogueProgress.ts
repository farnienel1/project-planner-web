/**
 * How far the ready-made materials list of a new company has got. Kept apart from `starterCatalogue.ts`, which holds the
 * 4,037 items, so a page can look at the mark without fetching them.
 *
 * `organizations/{orgId}.settings.starterMaterialCatalogueBatches` is written as 0 with the company itself and goes up
 * in the same save as each batch. With the last batch it goes, and `starterMaterialCatalogueVersion` says the list is
 * complete. A company without it (every one made before it existed) has nothing to finish. The iPhone reads neither.
 */
const BATCHES = 'starterMaterialCatalogueBatches'

/** What a new company's `settings` start with. */
export const STARTER_CATALOGUE_ON_ITS_WAY = { [BATCHES]: 0 }
/** The same field, as an update of the company names it. */
export const STARTER_CATALOGUE_BATCHES_PATH = `settings.${BATCHES}`

/** How many batches a company's list has so far; null when there is nothing to finish. */
export function starterCatalogueBatchesSaved(company: Record<string, unknown> | null | undefined): number | null {
  if (!company || company.starterMaterialCatalogueVersion != null) return null
  const saved = (company.settings as Record<string, unknown> | null | undefined)?.[BATCHES]
  return typeof saved === 'number' && Number.isInteger(saved) && saved >= 0 ? saved : null
}
