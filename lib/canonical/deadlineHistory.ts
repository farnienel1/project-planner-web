/**
 * Rulebook §23 (Android P634): the words of a deadline's history and of the deadlines that wait on it. Moved from web
 * `lib/deadlines/logic.ts` and `DeadlinePanels.tsx` unchanged. Every day and clock is the organisation's.
 */

import { partsInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { deadlineMovedNote } from './deadlineDisplay'
import { deadlineShortDayText } from './deadlineList'
import { dueDayKey } from './dueDates'
import type { DeadlineChangeDocument, DeadlineItemDocument } from './workDocumentReaders'

/** The stored `status` of a deadline in words (never the worked-out one, `deadlineDisplay`). */
export const DEADLINE_STATUS_LABELS = Object.freeze({
  notStarted: 'Not started',
  inProgress: 'In progress',
  blocked: 'Blocked',
  complete: 'Complete',
} as const)

/** "In progress"; "Not started" for anything unknown. */
export function deadlineStatusLabel(status: unknown): string {
  return Object.prototype.hasOwnProperty.call(DEADLINE_STATUS_LABELS, String(status))
    ? DEADLINE_STATUS_LABELS[status as keyof typeof DEADLINE_STATUS_LABELS]
    : DEADLINE_STATUS_LABELS.notStarted
}

function at(ms: number | null | undefined): Date | null {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms) : null
}

function day(ms: number | null | undefined, timeZone?: string | null): string {
  return deadlineShortDayText(dueDayKey(at(ms), timeZone))
}

/** An instant as "27 Nov, 14:05" in the organisation zone; '' for none. */
export function deadlineStampText(atMs: number | null | undefined, timeZone?: string | null): string {
  const instant = at(atMs)
  if (!instant) return ''
  const parts = partsInZone(instant, zoneOrLondon(timeZone))
  return `${day(atMs, timeZone)}, ${String(parts.h).padStart(2, '0')}:${String(parts.min).padStart(2, '0')}`
}

export type DeadlineHistoryLine = {
  id: string
  /** What happened: "Moved 3 days from 27 Nov → 30 Nov · Weather". */
  text: string
  /** Who and when: "Pat Lee · 27 Nov, 14:05". */
  stamp: string
}

function changeText(change: DeadlineChangeDocument, timeZone?: string | null): string {
  // A line stored without its own date reads the day it was written.
  const own = (ms: number | null) => day(ms ?? change.atMs, timeZone)
  switch (change.type) {
    case 'created':
      return change.dueMs != null ? `Created, due ${day(change.dueMs, timeZone)}` : 'Created'
    case 'rescheduled':
      return `${deadlineMovedNote(at(change.fromMs), at(change.toMs ?? change.atMs), timeZone) || 'Moved'} → ${own(change.toMs)} · ${change.reason ?? ''}`
    case 'progress':
      return `Progress updated to ${change.progress ?? 0}%`
    case 'status':
      return `Marked ${deadlineStatusLabel(change.status).toLowerCase()}`
    case 'completed':
      return `Completed on ${own(change.completedOnMs)}`
    case 'assigned':
      return `Assigned to ${change.assignedTo ?? ''}`
    case 'fileAttached':
      return `Attached file · ${change.name ?? 'File'}`
    case 'siteAuditAttached':
      return `Attached site audit · ${change.name ?? 'Site audit'}`
    default:
      return change.note ?? ''
  }
}

/** The history lines of one deadline (`parseDeadlineItem`), in the stored order: newest first. */
export function deadlineHistoryLines(
  item: Pick<DeadlineItemDocument, 'history'> | null | undefined,
  timeZone?: string | null
): DeadlineHistoryLine[] {
  return (item?.history ?? []).map((change) => ({
    id: change.id,
    text: changeText(change, timeZone),
    stamp: `${change.author} · ${deadlineStampText(change.atMs, timeZone)}`,
  }))
}

export const DEADLINE_DEPENDANTS_NOTE = 'They are not moved automatically. Review them after saving.'

export type DeadlineDependants = {
  /** "2 deadlines depend on this", above the rows; '' when none does. */
  heading: string
  /** The deadlines that wait on this one, in the given order: "· Second fix — currently due 27 Nov". */
  rows: Array<{ id: string; text: string }>
  /** Under the rows; '' when there are none. */
  note: string
}

/**
 * The deadlines that wait on deadline `id` (`dependsOn`, ids without case, §1) and the words Reschedule shows about them
 * when the new date is later. Moving a deadline never moves them.
 */
export function deadlineDependants(
  items: ReadonlyArray<Pick<DeadlineItemDocument, 'id' | 'title' | 'dueMs' | 'dependsOn'>> | null | undefined,
  id: string,
  timeZone?: string | null
): DeadlineDependants {
  const key = (value: unknown) => String(value ?? '').trim().toLowerCase()
  const rows = (items ?? [])
    .filter((item) => item && key(id) && (item.dependsOn ?? []).some((other) => key(other) === key(id)))
    .map((item) => ({
      id: item.id,
      text: `· ${item.title} — ${item.dueMs != null ? `currently due ${day(item.dueMs, timeZone)}` : 'no due date'}`,
    }))
  const one = rows.length === 1
  return {
    heading: rows.length > 0 ? `${rows.length} deadline${one ? '' : 's'} depend${one ? 's' : ''} on this` : '',
    rows,
    note: rows.length > 0 ? DEADLINE_DEPENDANTS_NOTE : '',
  }
}
