/**
 * What a timesheet save keeps of what another device stored since this page read the sheet (rulebook §8, 1.171.0,
 * Android launch P763). Price work, expenses and late extras are stored as whole lists, so a save that changed one entry
 * used to write the list as this page last saw it: an entry added meanwhile was gone, and nobody was told. The same person
 * on a second phone, or the person adding price work while their line manager declines another entry, both lost work.
 */
import { isPlainObject, sameFirestoreValue } from './changedFields'
import { normalizeDocumentId } from './scheduleSources'
import { parseTimesheetEntryDecision, timesheetEntryDeclinedWaiting } from './timesheetEntryReviews'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** The line manager's decision: one thing in two fields, compared by what it pays (`timesheetDecisionKey`). */
const DECISION_FIELDS = ['managerDecision', 'managerRevisedAmount']
/** Never compared: what the row is known by, and the reader's own marks on it. */
const READER_FIELDS = ['id', 'kind', 'reviewFingerprint', 'idStored']

/**
 * The decision inside an entry, to compare two as one thing: approved (also none), declined, edited with its amount, and
 * waiting for a review, at 0 or not. Waiting is not approved: a late extra that waits is not paid.
 */
export function timesheetDecisionKey(row: Record<string, unknown>): string {
  const decision = parseTimesheetEntryDecision(row.managerDecision)
  if (decision === 'edited') return `edited ${Number(row.managerRevisedAmount ?? NaN).toFixed(2)}`
  return timesheetEntryDeclinedWaiting(row) ? 'pending at 0' : decision
}

/**
 * A kept late-extra row's identity for `lateExtrasLayout` (its stored content; identical rows are interchangeable).
 * 1.146.0: the fields' order never counts — a phone's maps keep none, so the same row read twice can list its fields
 * in two orders. Still the row as JSON.
 */
export function lateExtraRowKey(row: Record<string, unknown>): string {
  return JSON.stringify(row, (_key, value: unknown) =>
    isRow(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value
  )
}

/** Where one row of the list to write comes from. Numbers are positions in the lists given. */
export type TimesheetEntryRowSource = {
  /** The row of `next`; null: the row is kept from `stored`. */
  next: number | null
  /** The row of `stored` that `storedFields` come from, or the whole row when `next` is null. */
  stored: number | null
  /** Fields another device changed and this page did not: taken from the stored row (removed when it has none). */
  storedFields: string[]
  /** Where both changed its files: the ones of the stored row's `evidence` this page has not seen, kept after its own. */
  storedFiles: number[]
  /**
   * This page declined it or gave it a new amount, and what it decided on has changed since: the decision does not count
   * and the entry waits for a review (`managerDecision` pending; `managerRevisedAmount` 0 for a declined one, else null).
   */
  waits: boolean
}

/** Each row's identity: its kind and id, without case, and which one of that id it is. A row without an id is its content. */
function keysOf(rows: ReadonlyArray<Row>): string[] {
  const seen = new Map<string, number>()
  return rows.map((row) => {
    const id = normalizeDocumentId(text(row.id))
    const key = `${text(row.kind)}|${id || lateExtraRowKey(row)}`
    const nth = seen.get(key) ?? 0
    seen.set(key, nth + 1)
    return `${key}|${nth}`
  })
}

/**
 * The rows a save writes for one list (`priceWorkEntries`, `expenseEntries` or `lateExtras`), the three copies read by the
 * same reader:
 * - an entry this page added or changed is written; one it deleted goes;
 * - an entry another device added since stays, after this page's own; one it deleted stays deleted unless this page
 *   changed it (a decision alone is not a change to it);
 * - an entry both changed keeps both changes, field by field; where they changed the same field this page's is written, and
 *   a file added since stays;
 * - the decision inside an entry (approved, declined, a new amount) is written only by a page that made it: one made since
 *   on another device stays, and one this page made on an entry the person changed since waits for a review (`waits`).
 * `loaded` null: this page read the sheet before anything was stored, so everything stored is another device's.
 *
 * `idStored: false` on a stored row says it has no id of its own (an old build's). Its place gives it its id, so such a
 * list cannot be matched safely: it is written as this page has it, as before 1.171.0. When nothing else changed the list, the answer is
 * always `next` as given.
 */
export function timesheetEntryRowsForSave(input: {
  stored: ReadonlyArray<Record<string, unknown>> | null | undefined
  loaded: ReadonlyArray<Record<string, unknown>> | null | undefined
  next: ReadonlyArray<Record<string, unknown>> | null | undefined
}): TimesheetEntryRowSource[] {
  const next = rowsOf(input.next)
  const stored = rowsOf(input.stored)
  const loaded = Array.isArray(input.loaded) ? rowsOf(input.loaded) : null
  const asGiven = (index: number): TimesheetEntryRowSource => ({ next: index, stored: null, storedFields: [], storedFiles: [], waits: false })
  if (loaded && stored.some((row) => row.idStored === false)) return next.map((_row, index) => asGiven(index))

  const nextKeys = keysOf(next)
  const storedKeys = keysOf(stored)
  const loadedKeys = keysOf(loaded ?? [])
  const loadedRow = (key: string): Row | null => (loaded && loadedKeys.includes(key) ? loaded[loadedKeys.indexOf(key)] : null)
  const fieldsBetween = (a: Row, b: Row): string[] =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
      (field) => !DECISION_FIELDS.includes(field) && !READER_FIELDS.includes(field) && !sameFirestoreValue(a[field] ?? null, b[field] ?? null)
    )

  const out: TimesheetEntryRowSource[] = []
  next.forEach((row, index) => {
    const before = loadedRow(nextKeys[index])
    if (!before) return out.push(asGiven(index))
    const mine = fieldsBetween(before, row)
    const at = storedKeys.indexOf(nextKeys[index])
    if (at < 0) return mine.length > 0 ? out.push(asGiven(index)) : undefined
    // A date the stored row lost is not a change: the page's stays.
    const changedThere = fieldsBetween(before, stored[at]).filter((field) => !(['date', 'startDate'].includes(field) && stored[at][field] == null))
    const storedFields = changedThere.filter((field) => !mine.includes(field))
    const known = new Set([before, row].flatMap((held) => rowsOf(held.evidence)).map((file) => text(file.path)))
    const storedFiles = changedThere.includes('evidence') && mine.includes('evidence') ? rowsOf(stored[at].evidence).flatMap((file, n) => (known.has(text(file.path)) ? [] : [n])) : []
    const decidedHere = timesheetDecisionKey(before) !== timesheetDecisionKey(row)
    const waits = decidedHere && storedFields.length + storedFiles.length > 0 && !['approved', 'pending'].includes(timesheetDecisionKey(row))
    // With a change of this page's own the stored decision was made on something else.
    if (!decidedHere && mine.length === 0 && timesheetDecisionKey(before) !== timesheetDecisionKey(stored[at])) storedFields.push(...DECISION_FIELDS)
    return out.push(storedFields.length > 0 || storedFiles.length > 0 ? { next: index, stored: at, storedFields, storedFiles, waits } : asGiven(index))
  })
  stored.forEach((_row, index) => {
    if (!nextKeys.includes(storedKeys[index]) && !loadedRow(storedKeys[index])) out.push({ next: null, stored: index, storedFields: [], storedFiles: [], waits: false })
  })
  return out
}

/** The list `timesheetEntryRowsForSave` describes. `storedRows`: the rows kept whole, when they differ from the ones compared. */
export function timesheetEntryRowsApplied(
  sources: ReadonlyArray<TimesheetEntryRowSource>,
  rows: { next: ReadonlyArray<Record<string, unknown>>; stored: ReadonlyArray<Record<string, unknown>>; storedRows?: ReadonlyArray<Record<string, unknown> | null> }
): Record<string, unknown>[] {
  return sources.map((source) => {
    if (source.next == null) return (rows.storedRows?.[source.stored!] ?? rows.stored[source.stored!]) as Row
    const row = { ...rows.next[source.next] }
    for (const field of source.storedFields) {
      const value = rows.stored[source.stored!][field]
      if (value === undefined) delete row[field]
      else row[field] = value
    }
    if (source.waits) {
      row.managerRevisedAmount = ['declined', 'pending at 0'].includes(timesheetDecisionKey(row)) ? 0 : null
      row.managerDecision = 'pending'
    }
    if (source.storedFiles.length > 0) row.evidence = [...rowsOf(row.evidence), ...source.storedFiles.map((n) => rowsOf(rows.stored[source.stored!].evidence)[n])]
    return row
  })
}

/**
 * The fields of a save that are empty: null, blank text, no rows, no entries in a map. On a page that read the sheet before
 * anything was stored (`loaded` null) an empty field was never filled in there, so it is not a change and is never written
 * over what another device stored since: its note, its price work, its signature. By name in alphabetical order (a phone keeps no order of fields).
 */
export function timesheetEmptyFields(fields: Record<string, unknown>): string[] {
  const empty = (value: unknown) =>
    value == null || value === '' || (Array.isArray(value) ? value.length === 0 : isPlainObject(value) && Object.keys(value).length === 0)
  return Object.keys(fields).filter((key) => empty(fields[key])).sort()
}

/** Something this page changed in the sheet that its save could not keep. `photo`: the file's name, or '' without one. */
export type TimesheetNotSaved = { kind: 'priceWork' | 'expense'; title: string; what: 'photo' | 'line' | 'decision'; photo?: string }

const comparedFields = (a: Row, b: Row): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (field) => field !== 'evidence' && !DECISION_FIELDS.includes(field) && !READER_FIELDS.includes(field) && !sameFirestoreValue(a[field] ?? null, b[field] ?? null)
  )

type TimesheetRowsSaved = { saved: TimesheetNotSaved[]; notSaved: TimesheetNotSaved[] }

/**
 * This page's changes to one list after its save (owner's list, point 41). `notSaved`: a line or a photo that is not in the
 * sheet, and a decision that does not count, because somebody deleted or changed the entry meanwhile. `after`: the rows the
 * sheet then holds. `decisions` false: an owner's save, which makes none.
 */
export function timesheetRowsSaved(input: {
  kind: 'priceWork' | 'expense'
  loaded: ReadonlyArray<Record<string, unknown>> | null | undefined
  next: ReadonlyArray<Record<string, unknown>> | null | undefined
  after: ReadonlyArray<Record<string, unknown>> | null | undefined
  decisions: boolean
}): TimesheetRowsSaved {
  const byKey = (rows: unknown) => new Map(keysOf(rowsOf(rows)).map((key, index) => [key, rowsOf(rows)[index]]))
  const [before, after] = [byKey(input.loaded), byKey(input.after)]
  const out: TimesheetRowsSaved = { saved: [], notSaved: [] }
  for (const [key, row] of byKey(input.next)) {
    const [was, is] = [before.get(key), after.get(key)]
    const said = { kind: input.kind, title: text(row.title) }
    const mine = was ? comparedFields(was, row) : null
    const kept = mine ? mine.every((field) => is && sameFirestoreValue(is[field] ?? null, row[field] ?? null)) : is != null
    if (!mine || mine.length > 0) out[kept ? 'saved' : 'notSaved'].push({ ...said, what: 'line' })
    if (kept) {
      const paths = (held: Row | undefined) => new Set(rowsOf(held?.evidence).map((file) => text(file.path)))
      const [had, has] = [paths(was), paths(is)]
      for (const file of rowsOf(row.evidence)) {
        const path = text(file.path)
        if (path && !had.has(path)) out[has.has(path) ? 'saved' : 'notSaved'].push({ ...said, what: 'photo', photo: text(file.name) })
      }
    }
    const decided = input.decisions && was != null && timesheetDecisionKey(was) !== timesheetDecisionKey(row)
    const counts = is != null && timesheetDecisionKey(is) === timesheetDecisionKey(row) && comparedFields(is, row).length === 0
    if (decided) out[counts ? 'saved' : 'notSaved'].push({ ...said, what: 'decision' })
  }
  return out
}

/**
 * What the notice says after a save: this save's `notSaved`, and what it said already (`shown`) until that same thing is
 * saved. Known by what the person reads, because a line or a photo that is added again has a new id.
 */
export function timesheetNotSavedAfter(shown: ReadonlyArray<TimesheetNotSaved> | null | undefined, lists: ReadonlyArray<TimesheetRowsSaved>): TimesheetNotSaved[] {
  const same = (a: TimesheetNotSaved, b: TimesheetNotSaved) =>
    a.kind === b.kind && a.what === b.what && text(a.title).toLowerCase() === text(b.title).toLowerCase() && (!text(a.photo) || text(a.photo) === text(b.photo))
  const notSaved = lists.flatMap((list) => list.notSaved)
  const done = [...lists.flatMap((list) => list.saved), ...notSaved]
  return [...(shown ?? []).filter((item) => !done.some((other) => same(item, other))), ...notSaved]
}

/** What the page says after such a save, or null when everything was kept. */
export function timesheetNotSavedMessage(notSaved: ReadonlyArray<TimesheetNotSaved> | null | undefined): string | null {
  const names = (notSaved ?? []).map(({ kind, title, what, photo }) => {
    const line = title ? `“${title}”` : kind === 'priceWork' ? 'price work' : 'an expense'
    if (what === 'photo') return photo ? `the photo “${photo}” on ${line}` : `a photo on ${line}`
    return what === 'decision' ? `your decision on ${line}` : `your change to ${line}`
  })
  if (names.length === 0) return null
  return `Not saved: ${names.join(', ')}. Somebody else changed this timesheet at the same time. Check it, then try again.`
}
