/**
 * A settings page's Save when somebody else saved the same page meanwhile (owner's list, point 44): only what this page
 * changed is laid over the settings as they are stored now, so an older value never goes back over a newer one.
 */
import { sameFirestoreValue } from './changedFields'

type Plain = Record<string, unknown>
const isPlain = (value: unknown): value is Plain => value != null && typeof value === 'object' && !Array.isArray(value)

function laidOver(opened: unknown, stored: unknown, draft: unknown, sets: ReadonlySet<string>, key: string): unknown {
  if (sameFirestoreValue(opened, draft)) return stored
  if (isPlain(opened) && isPlain(stored) && isPlain(draft)) {
    const out: Plain = {}
    for (const field of new Set([...Object.keys(stored), ...Object.keys(draft)])) {
      const value = laidOver(opened[field], stored[field], draft[field], sets, field)
      if (value !== undefined) out[field] = value
    }
    return out
  }
  if (Array.isArray(opened) && Array.isArray(stored) && Array.isArray(draft)) {
    if (sets.has(key)) {
      const kept = stored.filter((item) => draft.includes(item) || !opened.includes(item))
      return [...kept, ...draft.filter((item) => !opened.includes(item) && !kept.includes(item))]
    }
    if (opened.length === draft.length && stored.length === draft.length) {
      return draft.map((item, index) => laidOver(opened[index], stored[index], item, sets, ''))
    }
  }
  return draft
}

/**
 * The settings to save. `opened`: what the page showed before anything was changed on it (null: not known, then the draft
 * as it is). `stored`: what is stored now, read in the transaction that writes. `draft`: the page. Every field, and every
 * field inside a field, that this page did not change is the stored one; changed on both, it is this page's. A list keeps
 * its places (the first payment run, the second), unless it is named in `sets`: then each side's added and removed items
 * count (people left out of a warning, own places in My Schedule).
 */
export function settingsWithMyChanges<T>(input: { opened: T | null | undefined; stored: T; draft: T; sets?: ReadonlyArray<string> | null }): T {
  if (input.opened == null) return input.draft
  return laidOver(input.opened, input.stored, input.draft, new Set(input.sets ?? []), '') as T
}
