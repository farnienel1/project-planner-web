/**
 * Two people edit one document (§1, owner: "keep both people's changes"): what this person changed, laid over what is
 * stored now. An edit is judged against the form as it opened, never against the stored copy: everything a colleague
 * saved meanwhile differs from the form too, and would be put back.
 *
 * `documentWriteFields` compares one field with one field. These add the lists inside a document, where both people's
 * rows stay. Used by the sub contractor firm (`subcontractorFirmFields`), the wholesaler (`wholesalerFields`) and the
 * task (`taskEditFields`).
 */
import { documentWriteFields } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'

type Row = Record<string, unknown>

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The fields of `next` this person changed since the form opened (`null`: they emptied it). */
export function changedSinceOpened(opened: Row | null | undefined, next: Row): Row {
  const { set, remove } = documentWriteFields(opened ?? {}, next)
  return { ...set, ...Object.fromEntries(remove.map((key) => [key, null])) }
}

/** The first of `list` with one of `ids` (without case), taken off it, so two rows with one id keep their own values. */
function takeById<T extends { id?: unknown }>(list: T[], ids: ReadonlyArray<string>): T | null {
  const at = list.findIndex((row) => ids.some((id) => normalizeDocumentId(id) === normalizeDocumentId(row.id)))
  return at < 0 ? null : list.splice(at, 1)[0]
}

/**
 * A list of rows as the save writes it, in the stored order: every row this person changed or added, every other row as
 * it is stored now. A row they took off goes. One added on another device since the form opened stays, and one removed
 * there does not come back unless this person changed it. `write` gives a row of the save laid over its stored one
 * (null: a new row). Without `opened` rows nothing stored is ever removed.
 */
export function rowsOverStored<T extends { id: string }>(input: {
  stored: unknown
  opened: ReadonlyArray<T>
  saved: ReadonlyArray<T>
  /** The ids a stored row answers to: the stored one, else the one every reader gives it. */
  idsOf: (stored: Row, index: number) => ReadonlyArray<string>
  changed: (row: T, opened: T | null) => boolean
  write: (row: T, opened: T | null, stored: Row | null) => unknown
}): unknown[] {
  const saved = [...input.saved]
  const opened = [...input.opened]
  const out: unknown[] = []
  for (const [index, stored] of (Array.isArray(input.stored) ? input.stored : []).entries()) {
    if (!isRow(stored)) {
      out.push(stored)
      continue
    }
    const ids = input.idsOf(stored, index)
    const row = takeById(saved, ids)
    const was = takeById(opened, ids)
    if (row) out.push(input.write(row, was, stored))
    // Added on another device since the form opened, or a row no reader shows: kept as it is.
    else if (!was) out.push(stored)
  }
  for (const row of saved) {
    const was = takeById(opened, [row.id])
    if (input.changed(row, was)) out.push(input.write(row, was, null))
  }
  return out
}

/**
 * A list of plain values (photo links, ticked items, assignees) as the save writes it: what is stored now, less what
 * this person took off, plus what they added. `keyOf` is what two entries are the same by; a stored entry keeps its own
 * shape.
 */
export function valuesOverStored(input: {
  stored: unknown
  opened: ReadonlyArray<string>
  saved: ReadonlyArray<string>
  keyOf: (entry: unknown) => string
}): unknown[] {
  const keys = (list: ReadonlyArray<unknown>) => new Set(list.map(input.keyOf).filter(Boolean))
  const saved = keys(input.saved)
  const opened = keys(input.opened)
  const kept = (Array.isArray(input.stored) ? input.stored : []).filter((entry) => !opened.has(input.keyOf(entry)) || saved.has(input.keyOf(entry)))
  const held = keys(kept)
  const added = input.saved.filter((entry) => {
    const key = input.keyOf(entry)
    if (!key || opened.has(key) || held.has(key)) return false
    held.add(key)
    return true
  })
  return [...kept, ...added]
}
