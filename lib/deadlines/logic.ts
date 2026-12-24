/**
 * iOS parity source: Views/DLModels.swift, Views/DLScreens.swift
 * Urgency, risk and slippage are computed. They are never stored.
 */

import { newUuid } from '@/lib/firebase/firestoreUtils'
import {
  calendarDaysBetween,
  deadlineCompleted,
  deadlineCreatedHistory,
  deadlineDayText,
  deadlineEditedHistory,
  deadlineFileAttached,
  deadlineFloors,
  deadlineItemDisplay,
  deadlineMovedNote,
  deadlineProgressed,
  deadlineReopened,
  deadlineRescheduled,
  deadlineShortDayText,
  dueDayKey,
} from '@/lib/canonical'
import type { DeadlineDisplay } from '@/lib/canonical'
import { deadlineFromDocument, deadlineToDocument } from '@/lib/deadlines/document'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type { Deadline, DeadlineChange, DeadlineStatus } from '@/lib/deadlines/types'

/** Rulebook 1.23.0 §23: a date's day in the organisation zone (`dueDayKey`), never London or the browser. */
function dayKey(date: Date): string {
  return dueDayKey(date, organizationZoneOr())
}

const DAY_MS = 86_400_000

function dayIndex(date: Date): number {
  const [y, m, d] = dayKey(date).split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS)
}

/** Whole days from `now` to the due day; 0 with no due date. */
export function daysRemaining(item: Pick<Deadline, 'due'>, now: Date): number {
  const due = item.due ? dayKey(item.due) : ''
  const today = dayKey(now)
  return due && today ? calendarDaysBetween(today, due) : 0
}

/**
 * Rulebook 1.94.0 §23 `deadlineDisplay` for one stored deadline, on the organisation day: status, colour, tab, group
 * and words. The start is the start date, else the day it was created (`deadlineCreatedAt`).
 */
export function deadlineView(item: Deadline, now: Date): DeadlineDisplay {
  return deadlineItemDisplay(deadlineToDocument(item), now.getTime(), organizationZoneOr())
}

/** Rulebook 1.94.0 §23 `deadlineDayText` of a date's organisation day: "Fri 27 Nov" ("Fri 27 Nov 2026"). */
export function deadlineDayLabel(date: Date | null | undefined, withYear = false): string {
  return date ? deadlineDayText(dayKey(date), withYear) : ''
}

export function progressPercent(item: Pick<Deadline, 'progress'>): number {
  return Math.round(item.progress * 100)
}

export function statusLabel(status: DeadlineStatus): string {
  switch (status) {
    case 'notStarted':
      return 'Not started'
    case 'inProgress':
      return 'In progress'
    case 'blocked':
      return 'Blocked'
    case 'complete':
      return 'Complete'
  }
}

const londonDate = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: organizationZoneOr(), ...options }).format(date)

/** Rulebook `deadlineShortDayText` of a date's organisation day: "27 Nov". */
export function formatDay(date: Date): string {
  return deadlineShortDayText(dayKey(date))
}

export function formatStamp(date: Date): string {
  const day = formatDay(date)
  const time = londonDate(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${day}, ${time}`
}

export function formatWeekCommencing(date: Date): string {
  const index = dayIndex(date)
  const utc = new Date(index * DAY_MS)
  const weekday = utc.getUTCDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  const monday = new Date((index + mondayOffset) * DAY_MS)
  return `W/C ${formatDay(monday)}`
}

export function historyLine(change: DeadlineChange): string {
  const kind = change.kind
  switch (kind.type) {
    case 'created':
      return kind.due ? `Created, due ${formatDay(kind.due)}` : 'Created'
    case 'rescheduled': {
      // Rulebook 1.94.0 §23 `deadlineMovedNote`: "Moved 1 day from 27 Nov" (never "1 days").
      const note = deadlineMovedNote(kind.from, kind.to, organizationZoneOr())
      return `${note || 'Moved'} → ${formatDay(kind.to)} · ${kind.reason}`
    }
    case 'progress':
      return `Progress updated to ${kind.progress}%`
    case 'status':
      return `Marked ${statusLabel(kind.status).toLowerCase()}`
    case 'note':
      return kind.note
    case 'completed':
      return `Completed on ${formatDay(kind.completedOn)}`
    case 'assigned':
      return `Assigned to ${kind.assignedTo}`
    case 'fileAttached':
      return `Attached file · ${kind.name}`
    case 'siteAuditAttached':
      return `Attached site audit · ${kind.name}`
  }
}

/** "Ground Floor, 1st Floor" — every floor of the deadline, for cards and the detail sheet. */
export function deadlineLocationText(item: Pick<Deadline, 'location' | 'locations'>): string {
  return deadlineFloors(item).join(', ')
}

export function predecessors(items: Deadline[], item: Deadline): Deadline[] {
  const ids = new Set(item.dependsOn)
  return items.filter((row) => ids.has(row.id))
}

export function dependents(items: Deadline[], item: Deadline): Deadline[] {
  return items.filter((row) => row.dependsOn.includes(item.id))
}

/** Who is changing a deadline, when, and ids for the history lines it adds. */
function changedBy(author: string, now: Date) {
  return { author, atMs: now.getTime(), newIds: [newUuid(), newUuid(), newUuid()] }
}

/** Rulebook §23 `deadlineRescheduled`; null when it is refused (the same day, or no reason). */
export function rescheduleDeadline(item: Deadline, to: Date, reason: string, author: string, now: Date): Deadline | null {
  const result = deadlineRescheduled(deadlineToDocument(item), { dueDayKey: dayKey(to), reason }, changedBy(author, now), organizationZoneOr())
  return result.ok ? deadlineFromDocument(result.item) : null
}

export function setDeadlineProgress(item: Deadline, pct: number, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineProgressed(deadlineToDocument(item), pct, changedBy(author, now)))
}

export function completeDeadline(item: Deadline, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineCompleted(deadlineToDocument(item), changedBy(author, now)))
}

export function reopenDeadline(item: Deadline, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineReopened(deadlineToDocument(item), changedBy(author, now)))
}

/**
 * A one-press change on a deadline's sheet, made on the copy the save gives it. Pressing the same button again before
 * the first press has saved changes nothing more.
 */
export function pressedDeadline(press: 'complete' | 'reopen' | { progress: number }, author: string, now: Date): (from: Deadline) => Deadline {
  return (from) => {
    const complete = from.status === 'complete'
    if (press === 'complete') return complete ? from : completeDeadline(from, author, now)
    if (press === 'reopen') return complete ? reopenDeadline(from, author, now) : from
    return complete || progressPercent(from) === press.progress ? from : setDeadlineProgress(from, press.progress, author, now)
  }
}

export function applyCreatedHistory(item: Deadline, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineCreatedHistory(deadlineToDocument(item), changedBy(author, now)))
}

export function applyEditHistory(previous: Deadline, next: Deadline, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineEditedHistory(deadlineToDocument(previous), deadlineToDocument(next), changedBy(author, now)))
}

export function withFileAttached(item: Deadline, fileName: string, fileURL: string, author: string, now: Date): Deadline {
  return deadlineFromDocument(deadlineFileAttached(deadlineToDocument(item), { name: fileName, url: fileURL }, changedBy(author, now)))
}

export function projectNotificationName(siteName: string, jobNumber: string): string {
  const site = siteName.trim()
  const job = jobNumber.trim()
  if (!site) return job
  if (!job) return site
  return `${site} · ${job}`
}
