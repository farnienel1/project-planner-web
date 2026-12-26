/**
 * "Deadline assigned" for the newly added assignees, and the reminder rows of a saved deadline. Who gets one, the words
 * and the row ids are the rulebook's (§13 `deadlineAssignedNotices`, `deadlineReminderRowPlan`); this file only stores
 * them.
 */

import {
  deadlineAssignedNotices,
  deadlineReminderRowPlan,
  deadlineReminderRowsToDelete,
  permissionLevelOf,
  stableManagerId,
  type DeadlineReminderStoredRow,
  type NotificationCatalogueRow,
} from '@/lib/canonical'
import { deleteInboxNotificationToCome, inboxActorUserId, readInboxNotificationsAbout, saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { deadlineToDocument } from '@/lib/deadlines/document'
import type { Deadline } from '@/lib/deadlines/types'
import type { User } from '@/types'

export async function notifyNewDeadlineAssignees(params: {
  organizationId: string
  previous: Deadline | null
  current: Deadline
  projectName: string
  createdBy: string
  /** The signed-in user who assigned them (defaults to the signed-in uid). */
  actorUserId?: string | null
  /** The organisation roster (`users` on `organizationId`). */
  users?: ReadonlyArray<User>
}): Promise<void> {
  const users = params.users ?? []
  const actorId = String(params.actorUserId ?? '').trim() || inboxActorUserId()
  const actorUser = actorId ? users.find((row) => row.id === actorId) : undefined
  const rows = deadlineAssignedNotices({
    deadline: params.current,
    previousAssigneeIds: params.previous?.assigneeUserIds,
    projectName: params.projectName,
    createdBy: params.createdBy,
    actor: actorUser ? rulebookPerson(actorUser, users) : actorId || null,
    roster: rulebookRoster(users),
  })
  await Promise.all(
    rows.map((row) =>
      saveInboxNotification({
        id: row.id,
        organizationId: params.organizationId,
        type: 'deadline_assigned',
        title: row.title,
        message: row.message,
        userId: row.recipientUserId,
        relatedId: row.relatedId,
      })
    )
  )
}

/**
 * The reminder and due morning rows of a deadline that was just saved (§13 `deadlineReminderRowPlan`), under the ids
 * the iPhone gives them, so a row either app wrote first is left as it is. Each carries its own time and shows from
 * then. An admin's save first takes back the rows that are no longer right and were not shown yet
 * (`deadlineReminderRowsToDelete`): the security rules let nobody else.
 */
export async function saveDeadlineReminderRows(params: {
  organizationId: string
  /** The deadline as the person opened it, null for a new one. */
  previous: Deadline | null
  deadline: Deadline
  projectName: string
  timeZone: string
  /** Who saved it. */
  actor: User | null
  users: ReadonlyArray<User>
  operatives: ReadonlyArray<NotificationCatalogueRow>
}): Promise<void> {
  const { organizationId } = params
  const nowMs = Date.now()
  const input = {
    organizationId,
    deadline: deadlineToDocument(params.deadline),
    jobName: params.projectName,
    timeZone: params.timeZone,
    roster: rulebookRoster(params.users),
    catalogue: params.operatives,
  }
  // No answer from the server: as somebody who is not an admin.
  let stored: DeadlineReminderStoredRow[] | null = null
  if (params.actor && permissionLevelOf(params.actor) === 'admin') {
    stored = await readInboxNotificationsAbout(organizationId, stableManagerId(params.deadline.id)).catch(() => null)
  }
  if (stored) {
    const ids = deadlineReminderRowsToDelete({ ...input, nowMs, stored })
    const gone = await Promise.all(ids.map((id) => deleteInboxNotificationToCome(organizationId, id).catch(() => false)))
    stored = stored.filter((row) => !gone[ids.indexOf(row.id)])
  }
  const previous = params.previous && deadlineToDocument(params.previous)
  await Promise.all(
    deadlineReminderRowPlan({ ...input, nowMs, previous, stored }).map(async ({ id, set, ifTaken }) => {
      const save = (rowId: string) =>
        saveInboxNotification({
          id: rowId,
          organizationId,
          type: String(set.type),
          title: String(set.title),
          message: String(set.message),
          userId: String(set.userId),
          relatedId: String(set.relatedId),
          actorUserId: null,
          scheduledAt: new Date(Number(set.createdAt)),
        }).catch(() => false)
      if (!(await save(id)) && ifTaken) await save(ifTaken.id)
    })
  )
}
