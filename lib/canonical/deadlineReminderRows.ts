/**
 * Rulebook §13 (Android P679): the inbox rows of one deadline's reminder and due morning. The iPhone writes them
 * (`NotificationService.syncDeadlineInboxNotifications`) when a job's Deadlines open there and after each save, the
 * website after each save (point 67, 26 Dec). When they fire and in what words is `deadlineReminderNotices`.
 *
 * - One row per notice and per assignee's signed-in account (`notificationRecipientAccountId`); an id the roster
 *   cannot resolve gets none, and two ids of one person give one row.
 * - The id is fixed: `notificationDocumentId("{deadlineReminder|deadlineDue}|{deadline id}|{account id}")`, with the
 *   deadline's id as an iPhone holds it (`stableManagerId`: a UUID in upper case, any other id its fixed UUID). So two
 *   phones, or a phone twice, name the same row.
 * - `createOnly`: a row already stored is left as it is (`notificationCreateFields`), read or not. An installed iPhone
 *   does the same, so while a row stands under that id it adds none.
 * - A deadline moved to another day (1.188.0). An admin may delete a notice, so an admin's save takes back the rows
 *   that are no longer right and have not shown yet (`deadlineReminderRowsToDelete`), waits for the answer, and gives
 *   what is left as `stored`: the row for the new day then has the same id again. Nobody else may delete or read
 *   another person's notice (§16): when their own save moved the deadline, or put this person on it, and a row stands
 *   under the id already, the new day's row goes under `ifTaken`, the same id text with `|{YYYY-MM-DD}` of the due day
 *   at its end. Moved back to its first day too: an admin may have put another day's row under the usual id since. When
 *   nobody did, that person is reminded twice on that day, which is better than on the wrong day only.
 */
import { notificationDocumentId } from './bookingLeaveNotices'
import { dueDayKey } from './dueDates'
import { deadlineReminderNotices } from './localReminders'
import { notificationRecipientAccountId, type NotificationCatalogueRow, type NotificationRosterMember } from './notificationRecipients'
import { notificationCreateFields } from './recordsDocuments'
import { stableManagerId } from './staffAccess'

export type DeadlineReminderRow = {
  /** The document id (upper case). */
  id: string
  /** `organizations/{orgId}/notifications/{id}`. */
  path: string
  /** Every stored field; `createdAt` (epoch ms) is the notice's own time, so the row shows from then on. */
  set: Record<string, unknown>
  timestampFields: ['createdAt']
  createOnly: true
  /** Where the same fields go when a row stands under `id` already. Null: then nothing more is needed. */
  ifTaken: { id: string; path: string } | null
}

/** A reminder or due morning row of this deadline as it is stored now. */
export type DeadlineReminderStoredRow = {
  id: string
  type?: string | null
  userId?: string | null
  createdAtMs?: number | null
}

type ReminderDeadline = Parameters<typeof deadlineReminderNotices>[0]['deadline'] & {
  id?: string | null
  assigneeUserIds?: ReadonlyArray<string> | null
  originalDueMs?: number | null
  /** Newest first, as stored. */
  history?: ReadonlyArray<{ type?: string | null; dueMs?: number | null; fromMs?: number | null; toMs?: number | null } | null> | null
}

export type DeadlineReminderRowInput = {
  organizationId: string
  /** A deadline as `parseDeadlineItem` returns it. */
  deadline: ReminderDeadline
  /** As `deadlineReminderNotices`. The iPhone gives "site name · job number", or the one there is. */
  jobName?: string | null
  timeZone?: string | null
  roster: ReadonlyArray<NotificationRosterMember> | null | undefined
  /** The `operatives` rows, for an assignee stored under one of their ids. */
  catalogue?: ReadonlyArray<NotificationCatalogueRow> | null
}

const dueDayOf = (deadline: ReminderDeadline | null | undefined, timeZone?: string | null) =>
  dueDayKey(deadline?.dueDayKey || deadline?.dueMs, timeZone)

/**
 * The day a deadline was first due, '' when it has none: the day it was made with (history `created`), else
 * `originalDueMs`, else the day the oldest move left, else the day before this save, else the day it is due.
 */
function firstDueDay(deadline: ReminderDeadline, previous: ReminderDeadline | null | undefined, timeZone?: string | null): string {
  const history = deadline.history ?? []
  const made = history.find((line) => line?.type === 'created')?.dueMs
  const left = history.filter((line) => line?.type === 'rescheduled').at(-1)?.fromMs
  return (
    dueDayKey(made, timeZone) || dueDayKey(deadline.originalDueMs, timeZone) || dueDayKey(left, timeZone) ||
    dueDayOf(previous, timeZone) || dueDayOf(deadline, timeZone)
  )
}

function reminderAccountIds(deadline: ReminderDeadline, input: DeadlineReminderRowInput): string[] {
  const ids = (deadline.assigneeUserIds ?? []).map((id) => notificationRecipientAccountId(id, input.roster, input.catalogue))
  return [...new Set(ids.filter((id): id is string => Boolean(id)))]
}

const REMINDER_TYPES = ['deadline_reminder', 'deadline_due'] as const
type ReminderType = (typeof REMINDER_TYPES)[number]

const reminderRowId = (type: ReminderType, deadlineId: string, userId: string, day = '') =>
  notificationDocumentId([type === 'deadline_due' ? 'deadlineDue' : 'deadlineReminder', deadlineId, userId, ...(day ? [day] : [])].join('|'))

const storedFor = (stored: ReadonlyArray<DeadlineReminderStoredRow>, type: ReminderType, userId: string) =>
  stored.filter((row) => row.type === type && row.userId === userId)

export function deadlineReminderRowPlan(
  input: DeadlineReminderRowInput & {
    /** Now. Then a notice whose own day is over in the organisation is left out. Without it past ones are given too. */
    nowMs?: number | null
    /** The deadline as the person opened it, null for a new one. Without it no row is given for a taken id. */
    previous?: ReminderDeadline | null
    /** For an admin only: the rows that stand now, after `deadlineReminderRowsToDelete`. One not deleted is still in it. */
    stored?: ReadonlyArray<DeadlineReminderStoredRow> | null
  }
): DeadlineReminderRow[] {
  const organizationId = typeof input?.organizationId === 'string' ? input.organizationId.trim() : ''
  const deadlineId = stableManagerId(input?.deadline?.id)
  if (!organizationId || organizationId.includes('/') || !deadlineId) return []
  const { deadline, previous, stored, timeZone } = input
  const day = dueDayOf(deadline, timeZone)
  const today = typeof input.nowMs === 'number' ? dueDayKey(input.nowMs, timeZone) : ''
  const moved = Boolean(previous) && dueDayOf(previous, timeZone) !== day
  const before = previous ? reminderAccountIds(previous, input) : []
  const mayBeForAnotherDay = (userId: string) =>
    moved || (Boolean(previous) && !before.includes(userId) && day !== firstDueDay(deadline, previous, timeZone))
  const at = (id: string) => ({ id, path: `organizations/${organizationId}/notifications/${id}` })
  const rows: DeadlineReminderRow[] = []
  for (const userId of reminderAccountIds(deadline, input)) {
    for (const notice of deadlineReminderNotices(input)) {
      const noticeDay = dueDayKey(notice.fireAtMs, timeZone)
      if (noticeDay < today) continue
      const type: ReminderType = notice.type === 'deadline_due' ? 'deadline_due' : 'deadline_reminder'
      const [id, datedId] = [reminderRowId(type, deadlineId, userId), reminderRowId(type, deadlineId, userId, day)]
      const standing = stored ? storedFor(stored, type, userId) : []
      if (standing.some((row) => dueDayKey(row.createdAtMs, timeZone) === noticeDay)) continue
      const taken = standing.some((row) => row.id === id)
      if (taken && standing.some((row) => row.id === datedId)) continue
      const fields = notificationCreateFields({
        organizationId,
        type: notice.type,
        title: notice.title,
        message: notice.message,
        userId,
        relatedId: deadlineId,
        createdAt: notice.fireAtMs,
      })
      if (!fields) continue
      rows.push({
        ...at(taken ? datedId : id),
        set: fields.set,
        timestampFields: ['createdAt'],
        createOnly: true,
        ifTaken: !stored && mayBeForAnotherDay(userId) ? at(datedId) : null,
      })
    }
  }
  return rows
}

/**
 * 1.188.0, for an admin only (§16): the ids of the rows an admin's save takes back before it makes the new ones. Give
 * every row whose `relatedId` is the deadline. Of the people on the deadline now: each row that has not shown yet and is
 * for another day than the notice's, or for a notice that is not given any more (switched off, finished, no due day);
 * and each one under an id with a day at its end, unless the id without one is held by a row that was shown.
 *
 * A row that was shown is never in it, nor one of somebody who is not on the deadline now.
 */
export function deadlineReminderRowsToDelete(
  input: DeadlineReminderRowInput & { nowMs: number; stored: ReadonlyArray<DeadlineReminderStoredRow> | null | undefined }
): string[] {
  const deadlineId = stableManagerId(input?.deadline?.id)
  if (!deadlineId) return []
  const { nowMs, timeZone } = input
  const notices = deadlineReminderNotices(input)
  const shown = (row: DeadlineReminderStoredRow) => !(typeof row.createdAtMs === 'number' && row.createdAtMs > nowMs)
  return reminderAccountIds(input.deadline, input).flatMap((userId) =>
    REMINDER_TYPES.flatMap((type) => {
      const rows = storedFor(input.stored ?? [], type, userId)
      const id = reminderRowId(type, deadlineId, userId)
      const held = rows.some((row) => row.id === id && shown(row))
      const notice = notices.find((entry) => entry.type === type)
      const isRight = (row: DeadlineReminderStoredRow) =>
        notice != null && dueDayKey(row.createdAtMs, timeZone) === dueDayKey(notice.fireAtMs, timeZone)
      return rows.filter((row) => !shown(row) && !(isRight(row) && (row.id === id || held))).map((row) => row.id)
    })
  )
}
