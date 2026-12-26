/**
 * What the Tasks page's filter menus and chips show for a remembered filter, and where this browser keeps one (display
 * only). Which values are remembered is the rulebook's `pruneTaskFilters`; ids are compared with its
 * `normalizeDocumentId`.
 */

import { TASK_NO_FILTERS, normalizeDocumentId, parseTaskFilters, type TaskFilters } from '@/lib/canonical'

const FILTERS_KEY = 'pp.tasks.filters'

/** Where the filters of one company are kept (owner, 26 Dec): a change of company leaves the other's as they were. */
export function taskFiltersKey(organizationId: string, mode: 'main' | 'location'): string {
  return `${FILTERS_KEY}.${organizationId}.${mode}`
}

/**
 * The filters remembered for a company. None yet: the ones kept for the whole browser before, while they are there
 * (`moveBrowserTaskFilters` gives them to the first company opened). `read` is the browser's storage.
 */
export function rememberedTaskFilters(
  read: (key: string) => string | null,
  organizationId: string | null | undefined,
  mode: 'main' | 'location'
): Required<TaskFilters> {
  if (!organizationId) return { ...TASK_NO_FILTERS }
  try {
    const parsed = parseTaskFilters(JSON.parse(read(taskFiltersKey(organizationId, mode)) ?? read(`${FILTERS_KEY}.${mode}`) ?? 'null'))
    // A location tab is already one job: its project / small works filters never apply.
    return mode === 'location' ? { ...parsed, projectId: '', smallWorksId: '' } : parsed
  } catch {
    return { ...TASK_NO_FILTERS }
  }
}

/**
 * The filters kept for the whole browser before go to the first company opened, of the Tasks page and of a job's tab, and
 * are then removed, so no other company starts from them. A company's own are never replaced.
 */
export function moveBrowserTaskFilters(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, organizationId: string): void {
  for (const mode of ['main', 'location'] as const) {
    const old = storage.getItem(`${FILTERS_KEY}.${mode}`)
    if (old === null) continue
    const own = taskFiltersKey(organizationId, mode)
    if (storage.getItem(own) === null) storage.setItem(own, old)
    storage.removeItem(`${FILTERS_KEY}.${mode}`)
  }
}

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
