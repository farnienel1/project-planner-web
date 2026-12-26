/**
 * Rulebook §34 (owner: "Android's way everywhere, as bookings already work" and "keep both photos"): the save of one
 * task two people have open. Only what this person changed since their screen opened is written, over the task as it is
 * stored now. `taskWriteFields` decides the write itself, as for every task save.
 */
import { derivedRowId, documentIdSpellings } from './derivedIds'
import { changedSinceOpened, rowsOverStored, valuesOverStored } from './editMerge'
import { normalizeProjectTaskStatus, taskCompletionFields } from './operationsDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { TASK_COPY, taskChecklistAfterEdit, taskCompleteStep } from './taskRules'

type Fields = Record<string, unknown>
type Item = { id: string; title?: unknown; description?: unknown }

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])
const orNull = <T,>(value: T[]): T[] | null => (value.length > 0 ? value : null)
/** A stored photo or file: a link, or the `{ url }` row of an older app. */
const linkOf = (entry: unknown): string => {
  if (!entry || typeof entry !== 'object') return text(entry)
  const row = entry as Fields
  return text(row.url) || text(row.downloadURL) || text(row.fileURL)
}

const LINK_LISTS = ['attachedImageURLs', 'completionImages', 'completionFiles'] as const
const ASSIGNEES = [
  ['assignedOperativeIds', 'assignedOperativeId'],
  ['assignedManagerIds', 'assignedManagerId'],
] as const
/** A task holds one of each: its link and its name are one choice. */
const PDF = ['attachedFileURL', 'attachedFileName'] as const
const SITE_AUDIT = ['attachedSiteAuditId', 'attachedSiteAuditTitle'] as const
const HANDLED = new Set<string>([...LINK_LISTS, ...ASSIGNEES.flat(), ...PDF, ...SITE_AUDIT, 'items', 'completedItemIds', 'status', 'completedBy', 'completedAt'])

/**
 * The fields of an edit of a task, for `taskWriteFields(stored, fields)`. `opened` and `next` are `taskFields` of the
 * task as this person's screen opened it and as they save it; `stored` is `tasks/{id}` read with the save. A field they
 * did not change is left out, so what a colleague saved meanwhile stays.
 *
 * - Photos, proof files, ticks, assignees and checklist items: what this person added is added and what they took off
 *   comes off; everything else stays as it is stored now. A checklist item they changed keeps the rest of its stored
 *   row. The items keep this person's order only when they moved one.
 * - The PDF (and the site audit): a task holds one, so the last one stays. `message` tells this person their PDF
 *   replaced one put on since they opened the task. Taking the old PDF off never takes off the new one.
 * - Status: a task a colleague completed meanwhile stays completed, by them, whatever this person's older screen
 *   offered; only Reopen, on a screen that showed it completed, takes that off.
 *
 * `refusal` (only when there is one, point 38): this person completes the task while the checklist, as it is stored now
 * with their own ticks on it, still has something to tick, so a line added meanwhile is never passed over. Nothing is
 * written then: show the sentence, and the new line to tick.
 */
export function taskEditFields(input: { stored: Fields; opened: Fields; next: Fields }): { fields: Fields; message: string | null; refusal?: string } {
  const stored = input?.stored ?? {}
  const opened = input?.opened ?? {}
  const next = input?.next ?? {}
  const changed = changedSinceOpened(opened, next)
  const fields: Fields = Object.fromEntries(Object.entries(changed).filter(([key]) => !HANDLED.has(key)))

  for (const key of LINK_LISTS) {
    if (key in changed) fields[key] = orNull(valuesOverStored({ stored: stored[key], opened: list(opened[key]), saved: list(next[key]), keyOf: linkOf }))
  }

  const people = ASSIGNEES.map(([many, one]) => {
    const ids = (row: Fields) => valuesOverStored({ stored: row[many], opened: [], saved: list([row[one]]), keyOf: normalizeDocumentId }) as string[]
    const [was, now] = [ids(opened), ids(next)]
    const same = was.length === now.length && now.every((id) => was.some((other) => normalizeDocumentId(other) === normalizeDocumentId(id)))
    return { many, one, now, same, merged: valuesOverStored({ stored: ids(stored), opened: was, saved: now, keyOf: normalizeDocumentId }) as string[] }
  })
  // A task always has somebody: when two people each took a different one off, this person's choice stands, for the
  // operatives and the managers together (the group they left alone may be the one the other person emptied).
  const theirs = people.some(({ same }) => !same) && people.every(({ merged }) => merged.length === 0)
  for (const { many, one, now, same, merged } of people) {
    if (same && !(theirs && now.length > 0)) continue
    const ids = theirs ? now : merged
    fields[many] = orNull(ids)
    fields[one] = ids.find((id) => normalizeDocumentId(id) === normalizeDocumentId(stored[one])) ?? ids[0] ?? null
  }

  let message: string | null = null
  for (const pair of [PDF, SITE_AUDIT]) {
    if (!pair.some((key) => key in changed)) continue
    const [was, held, mine] = [opened, stored, next].map((row) => text(row[pair[0]]))
    const changedElsewhere = held !== was
    if (!mine && changedElsewhere) continue
    for (const key of pair) fields[key] = next[key] ?? null
    if (pair === PDF && changedElsewhere && held && held !== mine) message = TASK_COPY.toasts.pdfReplaced
  }

  if ('status' in changed) {
    const status = normalizeProjectTaskStatus(next.status)
    if (status === 'Completed') {
      Object.assign(fields, { status }, taskCompletionFields(stored, status, { completedBy: text(next.completedBy), now: next.completedAt }))
    } else if (normalizeProjectTaskStatus(stored.status) !== 'Completed' || normalizeProjectTaskStatus(opened.status) === 'Completed') {
      Object.assign(fields, { status, completedBy: null, completedAt: null })
    }
  }

  // Together, as they are written (`TASK_ITEMS_WRITE_GROUP`): a tick of an item stored without an id needs that id on it.
  if ('items' in changed || 'completedItemIds' in changed) {
    const items = checklistOverStored(stored, opened, next)
    const ticks = valuesOverStored({
      stored: stored.completedItemIds,
      opened: list(opened.completedItemIds),
      saved: list(next.completedItemIds),
      keyOf: normalizeDocumentId,
    })
    fields.items = orNull(items)
    fields.completedItemIds = orNull('items' in changed ? taskChecklistAfterEdit({ items: items as Item[], completedItemIds: ticks }) : ticks)
  }
  const completes = fields.status === 'Completed' && normalizeProjectTaskStatus(stored.status) !== 'Completed'
  const checklist = { items: (fields.items ?? stored.items) as Item[], completedItemIds: list('completedItemIds' in fields ? fields.completedItemIds : stored.completedItemIds) }
  if (completes && !taskCompleteStep(checklist).completeEnabled) return { fields, message, refusal: TASK_COPY.errors.checklistChanged }
  return { fields, message }
}

/** The checklist of the save over the stored one (`rowsOverStored`), in this person's order when they moved an item. */
function checklistOverStored(stored: Fields, opened: Fields, next: Fields): unknown[] {
  const itemsOf = (row: Fields) => (Array.isArray(row.items) ? (row.items as Item[]) : [])
  const boxes = (item: Item) => ({ title: text(item.title), description: text(item.description) })
  const taskIds = documentIdSpellings(next.id)
  const merged = rowsOverStored({
    stored: stored.items,
    opened: itemsOf(opened),
    saved: itemsOf(next),
    idsOf: (item, index) => (text(item.id) ? [text(item.id)] : taskIds.map((id) => derivedRowId(id, 'items', index, [text(item.title)]))),
    changed: (item, was) => !was || Object.keys(changedSinceOpened(boxes(was), boxes(item))).length > 0,
    write: (item, was, held) => ({
      ...held,
      id: text(held?.id) || item.id,
      ...(held && was ? changedSinceOpened(boxes(was), boxes(item)) : boxes(item)),
    }),
  })
  const [before, after] = [opened, next].map((row) => itemsOf(row).map((item) => normalizeDocumentId(item.id)))
  const unmoved = [...before.filter((id) => after.includes(id)), ...after.filter((id) => !before.includes(id))]
  if (unmoved.join() === after.join()) return merged
  const place = (item: unknown) => {
    const at = after.indexOf(normalizeDocumentId((item as Item | null)?.id))
    return at < 0 ? after.length : at
  }
  return [...merged].sort((a, b) => place(a) - place(b))
}
