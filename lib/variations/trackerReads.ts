import type { Variation, VariationTracker } from '@/lib/variations/variationModel'
import { subscribeParentVariations, subscribeVariationTracker } from '@/lib/variations/variationStorage'

export const VARIATIONS_LOADING = 'Loading variations…'
export const VARIATIONS_NOT_LOADED = 'Variations did not load. Check the connection and try again.'
export const VARIATION_TRACKER_NOT_LOADED = 'Variation numbering settings did not load. Check the connection and reload before adding variations.'

/** "None" and "off" are only said once `rows` / `tracker` is `read`: never while loading, never after a read that failed. */
export type TrackerReads = { rows: 'loading' | 'read' | 'failed'; tracker: 'loading' | 'read' | 'failed' }
export const TRACKER_READS_START: TrackerReads = { rows: 'loading', tracker: 'loading' }

/** The VO tracker's two live reads (the job's variations and its tracker settings), and how far each has come. */
export function watchVariationTracker(input: {
  organizationId: string
  parentId: string
  onRows: (rows: Variation[]) => void
  onTracker: (tracker: VariationTracker) => void
  onReads: (change: Partial<TrackerReads>) => void
}): () => void {
  let rowsFailed = false
  const stopRows = subscribeParentVariations(
    input.organizationId,
    input.parentId,
    (rows, answered) => {
      input.onRows(rows)
      if (!rowsFailed && (answered || rows.length > 0)) input.onReads({ rows: 'read' })
    },
    () => {
      rowsFailed = true
      input.onReads({ rows: 'failed' })
    }
  )
  const stopTracker = subscribeVariationTracker(
    input.organizationId,
    input.parentId,
    (tracker) => {
      input.onTracker(tracker)
      input.onReads({ tracker: 'read' })
    },
    () => input.onReads({ tracker: 'failed' })
  )
  return () => {
    stopRows()
    stopTracker()
  }
}
