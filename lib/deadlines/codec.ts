/**
 * iOS parity source: FirebaseBackend.swift deadlineMap / parseDeadline (~L8486).
 * Empty strings are written as "". Optional dates and reminderDaysBefore are null.
 */

import { Timestamp } from 'firebase/firestore'
import { deadlineItemWriteFields } from '@/lib/canonical'
import { asUppercaseUuid, isUuidString } from '@/lib/ios-parity/uuid'
import { deadlinesDocumentId, parseDeadlineItem } from '@/lib/canonical/workDocumentReaders'
import type { DeadlineItemDocument, DeadlineItemWrite } from '@/lib/canonical'
import type { Deadline, DeadlineChange } from '@/lib/deadlines/types'
import { deadlineChangeFromDocument, deadlineFromDocument, deadlineToDocument } from '@/lib/deadlines/document'

/** UUIDs upper case as Swift writes them; any other id exactly as stored (rulebook §1). */
function storedId(value: string): string {
  return isUuidString(value) ? asUppercaseUuid(value) : value.trim()
}

/** One stored history row. Reading is the rulebook's (`parseDeadlineItem`); the id keeps its stored case. */
export function parseDeadlineChange(map: Record<string, unknown>): DeadlineChange | null {
  const item = parseDeadlineItem({ id: 'change', history: [map] })
  const change = item?.history[0]
  return change ? deadlineChangeFromDocument(change) : null
}

/** The deadline as the website stores it: UUIDs in upper case. */
export function deadlineForSave(item: Deadline): DeadlineItemDocument {
  const doc = deadlineToDocument(item)
  return {
    ...doc,
    id: storedId(doc.id),
    dependsOn: doc.dependsOn.map(storedId),
    projectId: storedId(doc.projectId),
    siteAuditId: doc.siteAuditId ? storedId(doc.siteAuditId) : null,
    history: doc.history.map((change) => ({ ...change, id: storedId(change.id) })),
  }
}

/** The row with each of its `timestampFields` as a Firestore Timestamp. */
export function deadlineRowWithTimestamps(write: DeadlineItemWrite): Record<string, unknown> {
  const item = structuredClone(write.item)
  for (const path of write.timestampFields) {
    const keys = path.split('.')
    let at = item as Record<string, unknown>
    for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>
    const last = keys[keys.length - 1]
    at[last] = Timestamp.fromMillis(at[last] as number)
  }
  return item
}

const storedRows = new WeakMap<Deadline, Record<string, unknown>>()

/** The stored row a loaded deadline was read from, so a save can tell whether somebody changed it since. */
export function deadlineStoredRow(item: Deadline): Record<string, unknown> | null {
  return storedRows.get(item) ?? null
}

export function serializeDeadline(item: Deadline): Record<string, unknown> {
  return deadlineRowWithTimestamps(deadlineItemWriteFields(deadlineForSave(item)))
}

/**
 * One stored deadline. Reading is the rulebook's `parseDeadlineItem` (§1): the id, dependencies and assignee ids
 * keep their stored case and a non-UUID id is kept; an item with no id is skipped.
 */
export function parseDeadline(map: Record<string, unknown>, fallbackProjectId: string): Deadline | null {
  const item = parseDeadlineItem(map, { projectId: fallbackProjectId })
  if (!item) return null
  const deadline = deadlineFromDocument(item)
  storedRows.set(deadline, map)
  return deadline
}

/** `deadlinesDocumentId` (rulebook): `deadlines_{projects|smallWorks}_{KEY}`. */
export function deadlinesSettingsDocId(projectId: string, isSmallWorks: boolean): string {
  return deadlinesDocumentId(projectId, isSmallWorks)
}
