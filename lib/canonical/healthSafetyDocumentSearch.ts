/**
 * Rulebook §24 (Android P748): the search on a job's RAMS and Other documents, from the iPhone's
 * `ProjectHealthSafetyView` (`filteredRamsDocuments`, `filteredOtherDocuments`). The website has no such box.
 */

/** A row of `parseHealthSafetyDocument`: `ramsDocuments` or `otherDocuments`. */
export type HealthSafetySearchDocument = {
  id: string
  title?: string | null
  trade?: string | null
  /** RAMS only. */
  status?: string | null
  /** Other documents only. */
  category?: string | null
  fileName?: string | null
}

export const HEALTH_SAFETY_DOCUMENT_SEARCH_COPY = {
  rams: { placeholder: 'Search RAMS…', emptyTitle: 'No matching RAMS', emptyMessage: 'Try a different title, trade, or file name.' },
  other: {
    placeholder: 'Search other documents…',
    emptyTitle: 'No matching documents',
    emptyMessage: 'Try a different title, trade, or file name.',
  },
} as const

/**
 * The ids to show, in the list's order. The text is trimmed, any case; an empty search shows every document. RAMS match
 * on title, trade, status and file name; the others on title, trade, category as stored (`site_wide`, so "site wide"
 * finds nothing, as on the iPhone) and file name.
 */
export function healthSafetyDocumentSearch(input: {
  kind: 'rams' | 'other'
  documents: ReadonlyArray<HealthSafetySearchDocument> | null | undefined
  search?: string | null
}): string[] {
  const query = String(input?.search ?? '').trim().toLowerCase()
  return (input?.documents ?? [])
    .filter((row) => {
      if (!query) return true
      const own = input.kind === 'rams' ? row.status : row.category
      return [row.title, row.trade, own, row.fileName].some((value) => String(value ?? '').toLowerCase().includes(query))
    })
    .map((row) => row.id)
}
