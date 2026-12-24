/**
 * Rulebook §13 (Android P679): the inbox rows of one deadline's reminder and due morning, as the iPhone writes them
 * (`NotificationService.syncDeadlineInboxNotifications`) when a job's Deadlines open there and after each save. When
 * they fire and in what words is `deadlineReminderNotices`; the website does not write them.
 *
 * - One row per notice and per assignee's signed-in account (`notificationRecipientAccountId`); an id the roster
 *   cannot resolve gets none, and two ids of one person give one row.
 * - The id is fixed: `notificationDocumentId("{deadlineReminder|deadlineDue}|{deadline id}|{account id}")`, with the
 *   deadline's id as an iPhone holds it (`stableManagerId`: a UUID in upper case, any other id its fixed UUID). So two
 *   phones, or a phone twice, name the same row.
 * - `createOnly`: a row already stored is left as it is (`notificationCreateFields`), read or not. Nothing is updated
 *   or removed when the deadline moves, finishes or loses an assignee — the iPhone does neither.
 */
import { notificationDocumentId } from './bookingLeaveNotices'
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
}

export function deadlineReminderRowPlan(input: {
  organizationId: string
  /** A deadline as `parseDeadlineItem` returns it. */
  deadline: Parameters<typeof deadlineReminderNotices>[0]['deadline'] & {
    id?: string | null
    assigneeUserIds?: ReadonlyArray<string> | null
  }
  /** As `deadlineReminderNotices`. The iPhone gives "site name · job number", or the one there is. */
  jobName?: string | null
  timeZone?: string | null
  roster: ReadonlyArray<NotificationRosterMember> | null | undefined
  /** The `operatives` rows, for an assignee stored under one of their ids. */
  catalogue?: ReadonlyArray<NotificationCatalogueRow> | null
}): DeadlineReminderRow[] {
  const organizationId = typeof input?.organizationId === 'string' ? input.organizationId.trim() : ''
  const deadlineId = stableManagerId(input?.deadline?.id)
  if (!organizationId || organizationId.includes('/') || !deadlineId) return []
  const notices = deadlineReminderNotices(input)
  const rows = new Map<string, DeadlineReminderRow>()
  for (const assignee of input.deadline.assigneeUserIds ?? []) {
    const userId = notificationRecipientAccountId(assignee, input.roster, input.catalogue)
    if (!userId) continue
    for (const notice of notices) {
      const kind = notice.type === 'deadline_due' ? 'deadlineDue' : 'deadlineReminder'
      const id = notificationDocumentId(`${kind}|${deadlineId}|${userId}`)
      const fields = notificationCreateFields({
        organizationId,
        type: notice.type,
        title: notice.title,
        message: notice.message,
        userId,
        relatedId: deadlineId,
        createdAt: notice.fireAtMs,
      })
      if (!fields || rows.has(id)) continue
      rows.set(id, {
        id,
        path: `organizations/${organizationId}/notifications/${id}`,
        set: fields.set,
        timestampFields: ['createdAt'],
        createOnly: true,
      })
    }
  }
  return [...rows.values()]
}
