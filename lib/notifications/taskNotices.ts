/**
 * Writes the inbox rows for a new or completed task. Who gets one, the words and the row ids are the rulebook's
 * (§13 `taskCreatedNotices`, `taskCompletedNotices`); this file only stores them.
 */
import { taskCompletedNotices, taskCreatedNotices, type BookingCreatedNoticeRow } from '@/lib/canonical'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { ProjectTask, User } from '@/types'

type Row = { id: string; email?: string | null }

async function writeAll(organizationId: string, type: 'task_created' | 'task_completed', rows: ReadonlyArray<BookingCreatedNoticeRow>) {
  await Promise.all(
    rows.map((row) =>
      saveInboxNotification({
        id: row.id,
        organizationId,
        type,
        title: row.title,
        message: row.message,
        userId: row.recipientUserId,
        relatedId: row.relatedId,
      }).catch(() => undefined)
    )
  )
}

export async function notifyTaskCreated(input: {
  task: ProjectTask
  actor: User | null
  users: ReadonlyArray<User>
  operatives: ReadonlyArray<Row>
  managers: ReadonlyArray<Row>
}): Promise<void> {
  const rows = taskCreatedNotices({
    task: input.task,
    actor: input.actor ? rulebookPerson(input.actor, input.users) : null,
    roster: rulebookRoster(input.users),
    operatives: input.operatives,
    managers: input.managers,
  })
  await writeAll(input.task.organizationId, 'task_created', rows)
}

export async function notifyTaskCompleted(input: { task: ProjectTask; actor: User | null; users: ReadonlyArray<User> }): Promise<void> {
  // The roster also carries the names: an older task with no creator id is matched to the one person of that name.
  const byId = new Map(input.users.map((user) => [user.id, user]))
  const rows = taskCompletedNotices({
    task: input.task,
    actor: input.actor ? rulebookPerson(input.actor, input.users) : null,
    actorName: input.actor,
    roster: rulebookRoster(input.users).map((member) => ({
      ...member,
      firstName: byId.get(member.id)?.firstName ?? null,
      surname: byId.get(member.id)?.surname ?? null,
    })),
  })
  await writeAll(input.task.organizationId, 'task_completed', rows)
}
