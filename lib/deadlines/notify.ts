/**
 * "Deadline assigned" for the newly added assignees. Who gets one, the words and the row ids are the rulebook's
 * (§13 `deadlineAssignedNotices`); this file only stores them.
 */

import { deadlineAssignedNotices } from '@/lib/canonical'
import { inboxActorUserId, saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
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
