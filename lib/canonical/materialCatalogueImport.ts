/**
 * Rulebook 1.127.0 §28 (P83 from the Android chat): an uploaded catalogue file matched to the stored catalogue. Both
 * "Upload updated catalogue" and "Replace entire catalogue" make the catalogue equal the file; matching keeps the ids, so
 * jobs stay attached and a file without Catalogue IDs never makes duplicates. Before 1.127.0 web
 * (`MaterialCatalogueScreen`) and iOS (`MaterialCatalogStore.makeImportPlan`) each matched rows themselves.
 */

import type { MaterialCatalogueCsvRow } from './materialCatalogueCsv'
import { materialCatalogueWrites, type CatalogueItemWrite } from './operationsDocuments'
import { normalizeDocumentId } from './scheduleSources'

type StoredItem = { id: string; data: Record<string, unknown> | null | undefined }

function words(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Two materials are the same when name and product code match, ignoring case and extra spaces (the brand is not compared). */
export function materialIdentityKey(name: unknown, productCode?: unknown): string {
  return `${words(name)}|${words(productCode)}`
}

export const MATERIAL_CATALOGUE_IMPORT_NOT_LOADED_MESSAGE =
  'Your catalogue could not be read, so nothing was changed. Check your connection and try again.'
export const MATERIAL_CATALOGUE_IMPORT_EMPTY_MESSAGE = 'That CSV has no materials. The current catalogue was left unchanged.'

export type MaterialCatalogueImportPlan = {
  /** Nothing may be written when set. */
  error: string | null
  write: CatalogueItemWrite[]
  /** Stored ids to delete: items missing from the file. */
  remove: string[]
  added: number
  /** Matched items whose fields change; unchanged ones are not written. */
  updated: number
  unchanged: number
}

/**
 * The writes for an upload. `rows` come from `parseMaterialCatalogueCsv`; `stored` is a fresh read of the whole catalogue
 * (`loaded: false` when it failed: nothing is written). Each row is matched by Catalogue ID (without case), else by name
 * and product code; a stored item is matched once. Unmatched rows are new items and take the next of `newIds` (one per
 * row, made by the app), never an id from the file. A matched item keeps who created it and when.
 * A stored item is removed only when the file neither has its id nor names it in a row without an id.
 * When any row of the file could not be read (`unreadRows`), nothing is removed: a material missing from `rows` may be
 * one of those rows.
 */
export function materialCatalogueImportPlan(input: {
  rows: ReadonlyArray<MaterialCatalogueCsvRow>
  stored: ReadonlyArray<StoredItem>
  loaded: boolean
  newIds: ReadonlyArray<string>
  /** `parseMaterialCatalogueCsv(...).errors.length`: rows left out because they could not be read. */
  unreadRows?: number | null
  createdByUserId?: string | null
  createdByName?: string | null
  /** The app's timestamp for new items. */
  createdAt?: unknown
}): MaterialCatalogueImportPlan {
  const none = (error: string): MaterialCatalogueImportPlan => ({ error, write: [], remove: [], added: 0, updated: 0, unchanged: 0 })
  const rows = Array.isArray(input?.rows) ? input.rows : []
  if (input?.loaded !== true || !Array.isArray(input.stored)) return none(MATERIAL_CATALOGUE_IMPORT_NOT_LOADED_MESSAGE)
  if (rows.length === 0) return none(MATERIAL_CATALOGUE_IMPORT_EMPTY_MESSAGE)

  const exact = new Map<string, StoredItem>()
  const byId = new Map<string, StoredItem>()
  for (const item of input.stored) {
    if (!item?.id) continue
    exact.set(item.id, item)
    if (!byId.has(normalizeDocumentId(item.id))) byId.set(normalizeDocumentId(item.id), item)
  }
  const taken = new Set<string>()
  const claim = (item: StoredItem | undefined): StoredItem | undefined => {
    if (!item || taken.has(item.id)) return undefined
    taken.add(item.id)
    return item
  }
  // Every Catalogue ID first, so a row without one never takes an item another row names.
  const matches = rows.map((row) => (row.id ? claim(exact.get(row.id)) : undefined))
  rows.forEach((row, index) => {
    if (row.id) matches[index] ??= claim(byId.get(normalizeDocumentId(row.id)))
  })
  const byIdentity = new Map<string, StoredItem[]>()
  for (const item of input.stored) {
    if (!item?.id || taken.has(item.id)) continue
    const key = materialIdentityKey(item.data?.name, item.data?.productCode)
    byIdentity.set(key, [...(byIdentity.get(key) ?? []), item])
  }
  rows.forEach((row, index) => {
    matches[index] ??= claim(byIdentity.get(materialIdentityKey(row.name, row.productCode))?.shift())
  })
  // A row without an id that matches nothing and repeats another row is that material again, not a new one.
  const seen = new Set(rows.filter((row) => row.id).map((row) => materialIdentityKey(row.name, row.productCode)))
  const repeats = rows.map((row, index) => {
    if (row.id) return false
    const key = materialIdentityKey(row.name, row.productCode)
    const repeat = !matches[index] && seen.has(key)
    seen.add(key)
    return repeat
  })

  const spare = [...(input.newIds ?? [])].filter((id) => id && !byId.has(normalizeDocumentId(id)))
  const next = rows.flatMap((row, index) => {
    if (repeats[index]) return []
    const match = matches[index]
    return [{
      id: match?.id ?? spare.shift() ?? '',
      name: row.name,
      brand: row.brand,
      productCode: row.productCode,
      orderUnit: row.orderUnit,
      contentAmount: row.contentAmount,
      contentMeasure: row.contentMeasure,
      size: row.size,
      category: row.category,
      ...(match
        ? {}
        : { createdAt: input.createdAt, createdByUserId: input.createdByUserId ?? null, createdByName: input.createdByName ?? null }),
    }]
  })
  if (next.some((item) => !item.id)) throw new Error('materialCatalogueImportPlan needs one new id per row')
  const writes = materialCatalogueWrites({ stored: input.stored, next, loaded: true })
  const write = writes.write
  // A row without a Catalogue ID stands for every stored item it names, so a second item of that name stays.
  const named = new Set(rows.filter((row) => !row.id).map((row) => materialIdentityKey(row.name, row.productCode)))
  const remove =
    Number(input.unreadRows) > 0
      ? []
      : writes.remove.filter((id) => {
          const data = exact.get(id)?.data
          return !named.has(materialIdentityKey(data?.name, data?.productCode))
        })
  const added = write.filter((entry) => entry.create).length
  const updated = write.length - added
  return { error: null, write, remove, added, updated, unchanged: next.length - added - updated }
}
