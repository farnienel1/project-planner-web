/**
 * The VO tracker's Materials column (owner 7 Dec: "ensure it's clear in a list per VO and not too crammed"). Display
 * only: each stored material line's name and its quantity as the rulebook reader gives it (`variationMaterialQuantity`
 * — the stored text, e.g. "100m", "4", or "1-" when it is not a quantity). Nothing is calculated, converted or totalled.
 */
import { variationMaterialQuantity } from '@/lib/canonical'
import type { VariationMaterialLine } from '@/lib/variations/variationModel'

export type TrackerMaterialLine = { id: string; name: string; quantity: string }

/** Lines shown before "+N more". A list one longer than this is shown whole (never "+1 more" in place of one line). */
export const TRACKER_MATERIALS_SHOWN = 4

export function trackerMaterialLines(
  materials: ReadonlyArray<VariationMaterialLine> | null | undefined,
  shown: number = TRACKER_MATERIALS_SHOWN
): { lines: TrackerMaterialLine[]; more: number } {
  const all = (materials || []).map((line, index) => ({
    id: line.id || `material-${index}`,
    name: (line.name || '').trim(),
    quantity: variationMaterialQuantity(line as unknown as Record<string, unknown>).quantity.trim(),
  }))
  if (all.length <= shown + 1) return { lines: all, more: 0 }
  return { lines: all.slice(0, shown), more: all.length - shown }
}

/** "+3 more" (plain text, not a control). */
export function trackerMaterialsMoreText(more: number): string {
  return `+${more} more`
}

export const TRACKER_NO_MATERIALS = 'No materials'
