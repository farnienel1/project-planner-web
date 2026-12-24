/**
 * The website's `Deadline` (dates as Date) as the rulebook's `DeadlineItemDocument` (epoch milliseconds) and back.
 * Every rule about a deadline is the rulebook's (§23); this file only changes the shape.
 */

import type { DeadlineChangeDocument, DeadlineItemDocument } from '@/lib/canonical'
import type { Deadline, DeadlineChange, DeadlineChangeKind, DeadlineStatus } from '@/lib/deadlines/types'
import { DEADLINE_STATUSES } from '@/lib/deadlines/types'

const ms = (date: Date | null | undefined): number | null => (date ? date.getTime() : null)
const date = (value: number | null): Date | null => (value != null ? new Date(value) : null)

function statusOf(value: string): DeadlineStatus {
  return (DEADLINE_STATUSES as readonly string[]).includes(value) ? (value as DeadlineStatus) : 'notStarted'
}

const NO_CHANGE = {
  dueMs: null,
  fromMs: null,
  toMs: null,
  reason: null,
  progress: null,
  status: null,
  note: null,
  completedOnMs: null,
  assignedTo: null,
  name: null,
}

export function deadlineChangeDocument(change: DeadlineChange): DeadlineChangeDocument {
  const base = { ...NO_CHANGE, id: change.id, atMs: change.at.getTime(), author: change.author, type: change.kind.type as string }
  const kind = change.kind
  switch (kind.type) {
    case 'created':
      return { ...base, dueMs: ms(kind.due) }
    case 'rescheduled':
      return { ...base, fromMs: ms(kind.from), toMs: kind.to.getTime(), reason: kind.reason }
    case 'progress':
      return { ...base, progress: kind.progress }
    case 'status':
      return { ...base, status: kind.status }
    case 'note':
      return { ...base, note: kind.note }
    case 'completed':
      return { ...base, completedOnMs: kind.completedOn.getTime() }
    case 'assigned':
      return { ...base, assignedTo: kind.assignedTo }
    case 'fileAttached':
    case 'siteAuditAttached':
      return { ...base, name: kind.name }
  }
}

/** A line with no date of its own reads as now, as the screens have always shown it; a missing due date stays missing. */
export function deadlineChangeFromDocument(change: DeadlineChangeDocument): DeadlineChange {
  const at = date(change.atMs) ?? new Date()
  const when = (value: number | null) => date(value) ?? at
  let kind: DeadlineChangeKind
  switch (change.type) {
    case 'created':
      kind = { type: 'created', due: date(change.dueMs) }
      break
    case 'rescheduled':
      kind = { type: 'rescheduled', from: date(change.fromMs), to: when(change.toMs), reason: change.reason ?? '' }
      break
    case 'progress':
      kind = { type: 'progress', progress: change.progress ?? 0 }
      break
    case 'status':
      kind = { type: 'status', status: statusOf(change.status ?? '') }
      break
    case 'completed':
      kind = { type: 'completed', completedOn: when(change.completedOnMs) }
      break
    case 'assigned':
      kind = { type: 'assigned', assignedTo: change.assignedTo ?? '' }
      break
    case 'fileAttached':
      kind = { type: 'fileAttached', name: change.name ?? 'File' }
      break
    case 'siteAuditAttached':
      kind = { type: 'siteAuditAttached', name: change.name ?? 'Site audit' }
      break
    default:
      kind = { type: 'note', note: change.note ?? '' }
  }
  return { id: change.id, at, author: change.author, kind }
}

export function deadlineToDocument(item: Deadline): DeadlineItemDocument {
  const { start, due, completedAt, originalDue, history, locations, ...rest } = item
  return {
    ...rest,
    // A draft with no list is on its one floor.
    locations: locations && locations.length > 0 ? locations : item.location ? [item.location] : [],
    startMs: ms(start),
    startDayKey: null,
    dueMs: ms(due),
    dueDayKey: null,
    completedAtMs: ms(completedAt),
    originalDueMs: ms(originalDue),
    history: history.map(deadlineChangeDocument),
  }
}

export function deadlineFromDocument(doc: DeadlineItemDocument): Deadline {
  const { startMs, dueMs, completedAtMs, originalDueMs, history, ...rest } = doc
  const { startDayKey: _start, dueDayKey: _due, ...fields } = rest as typeof rest & { startDayKey?: unknown; dueDayKey?: unknown }
  return {
    ...fields,
    start: date(startMs),
    due: date(dueMs),
    completedAt: date(completedAtMs),
    originalDue: date(originalDueMs),
    history: history.map(deadlineChangeFromDocument),
  }
}
