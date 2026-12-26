/**
 * Rulebook §23 (Android P241, P242): what changing a job's deadlines writes. The words, the history lines and the
 * fields moved from web `lib/deadlines/logic.ts` and `codec.ts`; laying one person's changes over the stored list is
 * the iPhone's rule (`mergeDeadlineItemMaps`), which the website follows too (owner 20 Dec, row 18).
 *
 * A job's deadlines are one document (`deadlinesDocumentId`) with an `items` list, so a save is always a transaction:
 * read the list as stored, ask `deadlineListSavePlan`, write its rows. Never the whole list from the screen.
 */

import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { deadlineReopenFields, deadlineRescheduleReasonError, deadlineRescheduleReasonText } from './deadlineDisplay'
import { derivedRowId } from './derivedIds'
import { dueDayKey } from './dueDates'
import {
  DEADLINE_ASSIGNMENTS_DOCUMENT_ID,
  deadlineAssignmentWriteFields,
  deadlineLocationWriteFields,
  deadlineProjectKey,
  parseDeadlineItem,
  type DeadlineAssignmentWriteFields,
  type DeadlineChangeDocument,
  type DeadlineItemDocument,
} from './workDocumentReaders'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function msOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// ---------------------------------------------------------------------------------------------------------------
// One deadline as stored
// ---------------------------------------------------------------------------------------------------------------

export type DeadlineItemWrite = {
  /** The row to put in `items`. */
  item: Record<string, unknown>
  /** Dotted paths in `item` holding epoch milliseconds that the app writes as its SDK Timestamp (`history.0.at`). */
  timestampFields: string[]
}

function changeFields(change: DeadlineChangeDocument): { row: Record<string, unknown>; dates: string[] } {
  const row: Record<string, unknown> = { id: change.id, at: msOrNull(change.atMs), author: change.author ?? '', type: change.type }
  const dates = ['at']
  const date = (field: string, value: number | null) => {
    row[field] = msOrNull(value) ?? msOrNull(change.atMs)
    dates.push(field)
  }
  /** A due date the deadline did not have stays null: today is never written for it (1.164.0). */
  const dueDate = (field: string, value: number | null) => {
    row[field] = msOrNull(value)
    dates.push(field)
  }
  if (change.type === 'created') dueDate('due', change.dueMs)
  else if (change.type === 'rescheduled') {
    dueDate('from', change.fromMs)
    date('to', change.toMs)
    row.reason = change.reason ?? ''
  } else if (change.type === 'progress') row.progress = change.progress ?? 0
  else if (change.type === 'status') row.status = change.status ?? 'notStarted'
  else if (change.type === 'completed') date('completedOn', change.completedOnMs)
  else if (change.type === 'assigned') row.assignedTo = change.assignedTo ?? ''
  else if (change.type === 'fileAttached' || change.type === 'siteAuditAttached') row.name = change.name ?? ''
  else row.note = change.note ?? ''
  return { row, dates: dates.filter((field) => row[field] !== null) }
}

/**
 * One deadline as both apps store it: every field, no text as '', no date or reminder as null, floors through
 * `deadlineLocationWriteFields`. Ids are written as given.
 */
export function deadlineItemWriteFields(deadline: DeadlineItemDocument): DeadlineItemWrite {
  const floors = deadline.locations?.length ? deadline.locations : deadline.location ? [deadline.location] : []
  const item: Record<string, unknown> = {
    id: deadline.id,
    title: deadline.title,
    ...deadlineLocationWriteFields(floors),
    trade: deadline.trade ?? '',
    detail: deadline.detail ?? '',
    start: msOrNull(deadline.startMs),
    due: msOrNull(deadline.dueMs),
    completedAt: msOrNull(deadline.completedAtMs),
    assignees: [...(deadline.assignees ?? [])],
    assigneeUserIds: [...(deadline.assigneeUserIds ?? [])],
    company: deadline.company ?? '',
    status: deadline.status,
    progress: deadline.progress,
    isCritical: deadline.isCritical === true,
    dependsOn: [...(deadline.dependsOn ?? [])],
    blockedReason: deadline.blockedReason ?? '',
    reminderDaysBefore: deadline.reminderDaysBefore ?? null,
    originalDue: msOrNull(deadline.originalDueMs),
    contextKind: deadline.contextKind || 'Project',
    projectId: deadline.projectId ?? '',
    createdByUserId: deadline.createdByUserId ?? '',
    fileURL: deadline.fileURL ?? '',
    fileName: deadline.fileName ?? '',
    siteAuditId: deadline.siteAuditId ?? '',
    siteAuditTitle: deadline.siteAuditTitle ?? '',
  }
  const timestampFields = ['start', 'due', 'completedAt', 'originalDue'].filter((field) => item[field] !== null)
  item.history = (deadline.history ?? []).map((change, index) => {
    const { row, dates } = changeFields(change)
    timestampFields.push(...dates.map((field) => `history.${index}.${field}`))
    return row
  })
  return { item, timestampFields }
}

// ---------------------------------------------------------------------------------------------------------------
// The changes a person makes
// ---------------------------------------------------------------------------------------------------------------

export type DeadlineChangeBy = {
  /** The person's name, as history lines show it. */
  author: string
  /** Now, in epoch milliseconds. */
  atMs: number
  /** New ids (`NEW_DOCUMENT_ID_FORM`) for the history lines, used in order. A form save needs up to three. */
  newIds?: ReadonlyArray<string> | null
}

export type DeadlineChangeResult = { ok: true; item: DeadlineItemDocument; message: null } | { ok: false; item: null; message: string }

type HistoryLine = Partial<DeadlineChangeDocument> & { type: string }

/** `lines` in the order they happened; the newest is first in the stored history. */
function withHistory(item: DeadlineItemDocument, by: DeadlineChangeBy, lines: HistoryLine[]): DeadlineItemDocument {
  let history = item.history ?? []
  lines.forEach((line, index) => {
    const id = text(by.newIds?.[index]) || derivedRowId(item.id, 'history', history.length, [line.type, by.atMs, by.author])
    history = [
      {
        id,
        atMs: by.atMs,
        author: by.author,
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
        ...line,
      },
      ...history,
    ]
  })
  return { ...item, history }
}

export const DEADLINE_RESCHEDULE_SAME_DAY_MESSAGE = 'Pick a different date to continue'
export const DEADLINE_DUE_REQUIRED_MESSAGE = 'Choose a due date.'

const refused = (message: string): DeadlineChangeResult => ({ ok: false, item: null, message })
const changed = (item: DeadlineItemDocument): DeadlineChangeResult => ({ ok: true, item, message: null })

/** The first instant of a "YYYY-MM-DD" day in the organisation zone, or null for anything else. */
function dayMs(dayKey: unknown, timeZone?: string | null): number | null {
  const key = text(dayKey)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null
  const [year, month, day] = key.split('-').map(Number)
  const check = new Date(Date.UTC(year, month - 1, day))
  if (year < 1970 || year > 2100 || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  return dateFromDayKeyInZone(key, zoneOrLondon(timeZone)).getTime()
}

/**
 * A new due day. Refused without a day, on the same day, or without a reason ("Other" needs a note,
 * `deadlineRescheduleReasonError`). The first due day is kept as `originalDue`.
 */
export function deadlineRescheduled(
  item: DeadlineItemDocument,
  to: { dueDayKey: string; reason: string; note?: string | null },
  by: DeadlineChangeBy,
  timeZone?: string | null
): DeadlineChangeResult {
  const toMs = dayMs(to?.dueDayKey, timeZone)
  if (toMs === null) return refused(DEADLINE_DUE_REQUIRED_MESSAGE)
  if (item.dueMs !== null && dueDayKey(item.dueMs, timeZone) === text(to.dueDayKey)) {
    return refused(DEADLINE_RESCHEDULE_SAME_DAY_MESSAGE)
  }
  const error = deadlineRescheduleReasonError(to.reason, to.note)
  if (error) return refused(error)
  return changed(
    withHistory({ ...item, originalDueMs: item.originalDueMs ?? item.dueMs, dueMs: toMs, dueDayKey: text(to.dueDayKey) }, by, [
      { type: 'rescheduled', fromMs: item.dueMs, toMs, reason: deadlineRescheduleReasonText(to.reason, to.note) },
    ])
  )
}

/** Progress 0–100. Above 0 starts a deadline not started yet; 100 does not complete it. */
export function deadlineProgressed(item: DeadlineItemDocument, percent: number, by: DeadlineChangeBy): DeadlineItemDocument {
  const progress = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)))
  const status = progress > 0 && item.status === 'notStarted' ? 'inProgress' : item.status
  return withHistory({ ...item, progress: progress / 100, status }, by, [{ type: 'progress', progress }])
}

/** Complete, at 100%, now. */
export function deadlineCompleted(item: DeadlineItemDocument, by: DeadlineChangeBy): DeadlineItemDocument {
  return withHistory({ ...item, status: 'complete', progress: 1, completedAtMs: by.atMs }, by, [{ type: 'completed', completedOnMs: by.atMs }])
}

/**
 * Open again at the last progress before it was completed (`deadlineReopenFields`), with "Reopened at 50%" in the
 * history. One line on every app (owner, 26 Dec): `statusLine: true`, which also records the new status under it, is only
 * for an iPhone build that still asks for it.
 */
export function deadlineReopened(item: DeadlineItemDocument, by: DeadlineChangeBy, options?: { statusLine?: boolean | null } | null): DeadlineItemDocument {
  const fields = deadlineReopenFields([...(item.history ?? [])].reverse())
  const lines: HistoryLine[] = options?.statusLine === true ? [{ type: 'status', status: fields.status }] : []
  return withHistory({ ...item, status: fields.status, progress: fields.progressPercent / 100, completedAtMs: null }, by, [
    ...lines,
    { type: 'note', note: fields.note },
  ])
}

/** The uploaded file on the deadline (one at a time; the file it replaces stays in Storage, §24). */
export function deadlineFileAttached(item: DeadlineItemDocument, file: { name: string; url: string }, by: DeadlineChangeBy): DeadlineItemDocument {
  return withHistory({ ...item, fileName: file.name, fileURL: file.url }, by, [{ type: 'fileAttached', name: file.name }])
}

export type DeadlineForm = {
  title: string
  /** Every floor / area picked or typed. */
  locations?: ReadonlyArray<string> | null
  trade?: string | null
  detail?: string | null
  /** Null or '' only for a deadline that is stored without a due date, which may stay without one (1.187.0). */
  dueDayKey?: string | null
  /** Null or '' when the start date is switched off. */
  startDayKey?: string | null
  isCritical?: boolean | null
  /** The reminder switch: two days before. */
  reminder?: boolean | null
  /** The people picked, in the order shown, by users id and name. */
  assignees?: ReadonlyArray<{ id: string; name: string }> | null
  /** The site audit attached, or null for none (`deadlineSiteAuditTitle` is its title). */
  siteAudit?: { id: string; title: string } | null
  /** The name of a file picked and not uploaded yet; `deadlineFileAttached` follows the upload. */
  pickedFileName?: string | null
}

export const DEADLINE_REMINDER_DAYS_BEFORE = 2
export const DEADLINE_TITLE_REQUIRED_MESSAGE = 'Give the deadline a title to continue.'
export const DEADLINE_START_REQUIRED_MESSAGE = 'Choose a start date, or turn the start date off.'
export const DEADLINE_DUE_BEFORE_START_MESSAGE = 'The due date is before the start date.'

/** A site audit's title on a deadline: its own title, else its type. */
export function deadlineSiteAuditTitle(audit: { customTitle?: string | null; type?: string | null } | null | undefined): string {
  return text(audit?.customTitle) || text(audit?.type)
}

/** The deadline a saved form gives, before any history line. Dates are midnight of the organisation's day. */
function deadlineFromForm(
  existing: DeadlineItemDocument | null,
  form: DeadlineForm,
  context: { id: string; projectId: string; contextKind: string; userId: string },
  days: { dueMs: number | null; startMs: number | null }
): DeadlineItemDocument {
  const floors = deadlineLocationWriteFields(form.locations)
  const base: DeadlineItemDocument = existing ?? {
    id: context.id,
    title: '',
    location: null,
    locations: [],
    trade: null,
    detail: null,
    startMs: null,
    startDayKey: null,
    dueMs: null,
    dueDayKey: null,
    completedAtMs: null,
    assignees: [],
    assigneeUserIds: [],
    company: null,
    status: 'notStarted',
    progress: 0,
    isCritical: false,
    dependsOn: [],
    blockedReason: null,
    reminderDaysBefore: null,
    originalDueMs: null,
    history: [],
    contextKind: context.contextKind,
    projectId: context.projectId,
    createdByUserId: '',
    fileURL: null,
    fileName: null,
    siteAuditId: null,
    siteAuditTitle: null,
  }
  const people = form.assignees ?? []
  return {
    ...base,
    title: text(form.title),
    location: floors.location || null,
    locations: floors.locations,
    trade: text(form.trade) || null,
    detail: text(form.detail) || null,
    startMs: days.startMs,
    startDayKey: days.startMs === null ? null : text(form.startDayKey),
    dueMs: days.dueMs,
    dueDayKey: days.dueMs === null ? null : text(form.dueDayKey),
    isCritical: form.isCritical === true,
    reminderDaysBefore: form.reminder === true ? DEADLINE_REMINDER_DAYS_BEFORE : null,
    contextKind: context.contextKind,
    projectId: context.projectId,
    createdByUserId: base.createdByUserId || context.userId,
    assigneeUserIds: people.map((person) => person.id),
    assignees: people.map((person) => person.name),
    fileName: text(form.pickedFileName) || base.fileName,
    siteAuditId: form.siteAudit?.id || null,
    siteAuditTitle: form.siteAudit ? form.siteAudit.title : null,
  }
}

/** The history lines a new deadline starts with: created, then who it was given to. */
export function deadlineCreatedHistory(item: DeadlineItemDocument, by: DeadlineChangeBy, options?: { siteAuditLine?: boolean | null } | null): DeadlineItemDocument {
  const lines: HistoryLine[] = [{ type: 'created', dueMs: item.dueMs }]
  if (item.assignees.length > 0) lines.push({ type: 'assigned', assignedTo: item.assignees.join(', ') })
  if (options?.siteAuditLine === true && item.siteAuditId && item.siteAuditTitle) lines.push({ type: 'siteAuditAttached', name: item.siteAuditTitle })
  return withHistory({ ...item, history: [] }, by, lines)
}

/** The history lines an edit adds: who it is given to now (when that changed and somebody is picked), a new site audit. */
export function deadlineEditedHistory(previous: DeadlineItemDocument, next: DeadlineItemDocument, by: DeadlineChangeBy): DeadlineItemDocument {
  const before = new Set(previous.assigneeUserIds)
  const after = new Set(next.assigneeUserIds)
  const samePeople = before.size === after.size && [...before].every((id) => after.has(id))
  const lines: HistoryLine[] = []
  if (!samePeople && next.assignees.length > 0) lines.push({ type: 'assigned', assignedTo: next.assignees.join(', ') })
  if (next.siteAuditId && next.siteAuditId !== previous.siteAuditId && next.siteAuditTitle) lines.push({ type: 'siteAuditAttached', name: next.siteAuditTitle })
  return withHistory(next, by, lines)
}

/**
 * The New / Edit deadline form's Save: the deadline with its history lines, or why it cannot be saved. A site audit is
 * attached here; a file is uploaded after this and added with `deadlineFileAttached`. A due date is needed, but for a
 * deadline stored without one: left empty, it stays without one (1.187.0), and no app fills in today.
 *
 * The apps differ today, so each says which it does: `allowDueBeforeStart` (the iPhone saves a due day before the
 * start day, the website refuses it) and `siteAuditLineOnCreate` (the iPhone writes "Attached site audit" on a new
 * deadline too).
 */
export function deadlineFormSave(input: {
  /** The deadline being edited, as it was opened; null for a new one. */
  existing: DeadlineItemDocument | null
  form: DeadlineForm
  /** A new deadline's id, the job's document id, "Project" or "Small Work", and the signed-in account. */
  context: { id: string; projectId: string; contextKind: string; userId: string }
  by: DeadlineChangeBy
  timeZone?: string | null
  allowDueBeforeStart?: boolean | null
  siteAuditLineOnCreate?: boolean | null
}): DeadlineChangeResult {
  const { existing, form, context, by } = input
  if (!text(form?.title)) return refused(DEADLINE_TITLE_REQUIRED_MESSAGE)
  const staysWithoutDue = existing != null && existing.dueMs == null && !text(form.dueDayKey)
  const dueMs = staysWithoutDue ? null : dayMs(text(form.dueDayKey), input.timeZone)
  if (dueMs === null && !staysWithoutDue) return refused(DEADLINE_DUE_REQUIRED_MESSAGE)
  const startMs = text(form.startDayKey) ? dayMs(form.startDayKey, input.timeZone) : null
  if (text(form.startDayKey) && startMs === null) return refused(DEADLINE_START_REQUIRED_MESSAGE)
  if (startMs !== null && dueMs !== null && dueMs < startMs && input.allowDueBeforeStart !== true) return refused(DEADLINE_DUE_BEFORE_START_MESSAGE)
  const next = deadlineFromForm(existing, form, context, { dueMs, startMs })
  return changed(existing ? deadlineEditedHistory(existing, next, by) : deadlineCreatedHistory(next, by, { siteAuditLine: input.siteAuditLineOnCreate }))
}

// ---------------------------------------------------------------------------------------------------------------
// The save
// ---------------------------------------------------------------------------------------------------------------

export type DeadlineListRow =
  | { source: 'stored'; index: number }
  | ({ source: 'next'; id: string } & DeadlineItemWrite)

export type DeadlineListSavePlan = {
  /** False: write nothing. */
  changed: boolean
  /** The new `items`, in order: a stored row exactly as stored (`index` into `stored`), or a row to write. */
  rows: DeadlineListRow[]
  /** The person's changes that were not applied: somebody else changed or deleted that deadline meanwhile. */
  notApplied: { id: string; title: string }[]
  /** `deadlineNotAppliedMessage(notApplied)`, null when everything was applied. */
  message: string | null
  /** The other fields of the document, written with `items` as a merge; `updatedAt` is the server time. */
  set: { projectId: string }
  serverTimeFields: ['updatedAt']
  /** Then, as its own partial update: this job's people in `settings/deadlineAssignments`. */
  assignments: ({ documentId: string } & DeadlineAssignmentWriteFields) | null
}

export function deadlineNotAppliedMessage(notApplied: ReadonlyArray<{ title: string }> | null | undefined): string | null {
  const titles = (notApplied ?? []).map((row) => row.title)
  return titles.length === 0 ? null : `Not saved — changed or deleted on another device: ${titles.join(', ')}. Check it and try again.`
}

/** A row's text with its fields in name order, so two rows with the same values are equal whoever wrote them. */
function sameText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sameText).join(',')}]`
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>
    return `{${Object.keys(row).sort().map((key) => `${JSON.stringify(key)}:${sameText(row[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const rowId = (id: string) => id.trim().toLowerCase()

type ReadRow = { item: DeadlineItemDocument; text: string }

function readRow(raw: unknown, projectId: string): ReadRow | null {
  const item = parseDeadlineItem(raw, { projectId })
  // An id in another letter case is the same deadline (§1).
  return item ? { item, text: sameText({ ...item, id: rowId(item.id) }) } : null
}

/** Rows by id (trimmed, any letter case); the first of two rows with one id wins. */
function rowsById(list: ReadonlyArray<unknown>, projectId: string): Map<string, ReadRow> {
  const out = new Map<string, ReadRow>()
  for (const raw of list) {
    const row = readRow(raw, projectId)
    if (row && !out.has(rowId(row.item.id))) out.set(rowId(row.item.id), row)
  }
  return out
}

/**
 * Lays one person's changes over the list as stored now (§1: never rewrite a list from a possibly stale copy).
 *
 * `base` is what they had loaded and `next` what they want: a deadline that differs is an edit, one only in `next` is
 * new, one only in `base` is deleted. An edit or a delete applies only while the stored deadline is still the one they
 * loaded; otherwise the stored one stays and it is in `notApplied`, so a deadline somebody deleted never comes back
 * and two people's changes to different deadlines are both kept. `base` and `next` may be just the deadlines this save
 * is about. Pass the raw stored rows they were loaded from as `loaded`, when the app kept them: they are compared
 * instead of `base`.
 *
 * `base: null` with `addOnly` is a list an older build queued without the list it loaded: only its new deadlines are
 * added.
 */
export function deadlineListSavePlan(input: {
  projectId: string
  /** The stored `items` now, read in the same transaction (`[]` when there is no document). */
  stored: ReadonlyArray<unknown> | null | undefined
  base: ReadonlyArray<DeadlineItemDocument> | null
  next: ReadonlyArray<DeadlineItemDocument>
  loaded?: ReadonlyArray<unknown> | null
  addOnly?: boolean | null
}): DeadlineListSavePlan {
  const projectId = text(input?.projectId)
  const stored = Array.isArray(input?.stored) ? input.stored : []
  const storedRows = rowsById(stored, projectId)
  const writes = new Map<string, DeadlineItemWrite>()
  for (const item of input.next ?? []) {
    if (rowId(item.id) && !writes.has(rowId(item.id))) writes.set(rowId(item.id), deadlineItemWriteFields(item))
  }
  const nextRows = rowsById([...writes.values()].map((write) => write.item), projectId)
  const baseRows = input.base ? rowsById(input.base.map((item) => deadlineItemWriteFields(item).item), projectId) : storedRows
  const loadedRows = input.loaded ? rowsById(input.loaded, projectId) : baseRows
  const addOnly = input.addOnly === true

  let rows: DeadlineListRow[] = stored.map((_, index) => ({ source: 'stored', index }))
  const notApplied: { id: string; title: string }[] = []
  let anyChange = false
  const at = (id: string) =>
    rows.findIndex((row) => {
      if (row.source === 'next') return rowId(row.id) === id
      const raw = stored[row.index] as { id?: unknown } | null | undefined
      return rowId(text(raw?.id)) === id
    })
  const isLoadedCopy = (id: string) => storedRows.get(id)?.text === loadedRows.get(id)?.text
  const refuse = (row: ReadRow) => notApplied.push({ id: row.item.id, title: row.item.title })

  for (const [id, write] of writes) {
    const want = nextRows.get(id)
    if (!want) continue
    const row: DeadlineListRow = { source: 'next', id: want.item.id, ...write }
    const storedRow = storedRows.get(id)
    if (!addOnly && baseRows.has(id)) {
      if (want.text === baseRows.get(id)?.text) continue
      if (storedRow?.text === want.text) continue // Already saved (an earlier try whose answer was lost).
      if (!storedRow || !isLoadedCopy(id)) {
        refuse(want)
        continue
      }
      // The stored id keeps its letter case (§1).
      rows[at(id)] = { ...row, id: storedRow.item.id, item: { ...write.item, id: storedRow.item.id } }
      anyChange = true
    } else if (!storedRow) {
      rows.push(row)
      anyChange = true
    } else if (storedRow.text !== want.text) refuse(want)
  }
  if (!addOnly) {
    for (const [id, row] of [...baseRows].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
      if (writes.has(id) || !storedRows.has(id)) continue
      if (!isLoadedCopy(id)) {
        refuse(row)
        continue
      }
      const index = at(id)
      rows = rows.filter((_, position) => position !== index)
      anyChange = true
    }
  }

  const assigneeUserIds = rows.flatMap((row) => {
    const read = readRow(row.source === 'stored' ? stored[row.index] : row.item, projectId)
    return read ? read.item.assigneeUserIds : []
  })
  const assignments = deadlineAssignmentWriteFields({ projectId, assigneeUserIds })
  return {
    changed: anyChange,
    rows,
    notApplied,
    message: deadlineNotAppliedMessage(notApplied),
    set: { projectId: deadlineProjectKey(projectId) },
    serverTimeFields: ['updatedAt'],
    assignments: assignments ? { documentId: DEADLINE_ASSIGNMENTS_DOCUMENT_ID, ...assignments } : null,
  }
}
