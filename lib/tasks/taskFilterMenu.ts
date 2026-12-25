/**
 * What the Tasks page's filter menus and chips show for a remembered filter (display only). Which values are remembered
 * is the rulebook's `pruneTaskFilters`; ids are compared with its `normalizeDocumentId`.
 */

import { normalizeDocumentId } from '@/lib/canonical'

export type TaskFilterMenuOption = { value: string; label: string; count: number }
type Location = { id: string; code: string; name: string }

const sameId = (a: string, b: string) => normalizeDocumentId(a) === normalizeDocumentId(b)

/** A job's number and name on its chip, or `fallback` when the job is not listed. */
export function taskFilterLocationLabel(locations: ReadonlyArray<Location>, id: string, fallback: string): string {
  const row = locations.find((location) => sameId(location.id, id))
  return row ? [row.code, row.name].filter(Boolean).join(' · ') || 'Untitled' : fallback
}

/**
 * Review of #458: the select never shows "All" while a remembered value still applies — a value that exists but has
 * no task in this tab stays listed with a count of 0. The selected option carries the value as it is remembered, so the
 * select finds it when the job's id is stored in another letter case.
 */
export function withSelected(
  list: ReadonlyArray<TaskFilterMenuOption>,
  value: string,
  source: ReadonlyArray<{ value: string; label: string }> | ReadonlyArray<Location>
): ReadonlyArray<TaskFilterMenuOption> {
  if (!value || list.some((row) => row.value === value)) return list
  if (list.some((row) => sameId(row.value, value))) return list.map((row) => (sameId(row.value, value) ? { ...row, value } : row))
  const found = (source as ReadonlyArray<{ value: string; label: string } | Location>).find((row) => sameId('value' in row ? row.value : row.id, value))
  if (!found) return list
  return [{ value, label: 'label' in found ? found.label : taskFilterLocationLabel([found], value, ''), count: 0 }, ...list]
}
