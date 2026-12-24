import { mergeVariationSources as canonicalMergeVariationSources, normalizeDocumentId, variationParentIdForms } from '@/lib/canonical'
import type { Variation } from '@/lib/variations/variationModel'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Items may be an array or a map keyed by variation id. */
export function fallbackItemMaps(data: Record<string, unknown> | undefined): Record<string, unknown>[] {
  if (!data) return []
  const items = data.items
  if (Array.isArray(items)) return items.filter(isRecord)
  if (isRecord(items)) {
    return Object.entries(items).flatMap(([id, value]) => {
      if (!isRecord(value)) return []
      const row = { ...value }
      if (typeof row.id !== 'string' || !row.id.trim()) row.id = id
      return [row]
    })
  }
  return []
}

/**
 * The job (of `jobIds`) each variation `parentId` stands for: §1 "Job keys" `variationParentIdForms`, without letter
 * case. A job's own stored id wins over another job's older form. Look a row up with `normalizeDocumentId(row.parentId)`.
 */
export function jobIdByVariationParent(jobIds: ReadonlyArray<string>): Map<string, string> {
  const jobs = new Map<string, string>()
  for (const jobId of jobIds) if (jobId) jobs.set(normalizeDocumentId(jobId), jobId)
  for (const jobId of jobIds) {
    for (const form of variationParentIdForms(jobId)) {
      const key = normalizeDocumentId(form)
      if (!jobs.has(key)) jobs.set(key, jobId)
    }
  }
  return jobs
}

/**
 * Rulebook 1.23.0 §22 `mergeVariationSources`: one row per id (without case); the newer `updatedAt` wins and the
 * collection row wins a tie, then item documents, then the settings log.
 */
export function mergeVariationSources(
  collectionRows: Variation[],
  fallbackRows: Variation[],
  itemDocs: Variation[] = []
): Variation[] {
  const withMs = (rows: Variation[]) => rows.map((row) => ({ id: row.id, updatedAtMs: row.updatedAt?.getTime?.() ?? 0, row }))
  return canonicalMergeVariationSources(withMs(collectionRows), withMs(fallbackRows), withMs(itemDocs)).map((entry) => entry.row)
}
