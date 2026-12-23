/**
 * The inbox rows a task or a deadline writes (rulebook §13; Android P239, P241): their words, ids and recipients, so
 * every app writes the same row once. The caller stores each row with `notificationCreateFields` (type
 * `task_created`, `task_completed` or `deadline_assigned`), and the id makes a second save of the same task write
 * nothing new.
 */

import { notificationDocumentId, type BookingCreatedNoticeRow } from './bookingLeaveNotices'
import { deadlineAssignedRecipients, excludeActor, noticePersonName, taskCompletedRecipients } from './notificationRecipients'

export const TASK_CREATED_NOTICE_TITLE = 'New Task Assigned'
export const TASK_COMPLETED_NOTICE_TITLE = 'Task Completed'
export const DEADLINE_ASSIGNED_NOTICE_TITLE = 'Deadline assigned'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
function key(value: unknown): string {
  return text(value).toLowerCase()
}

export type TaskNoticeAssignment = {
  assignedOperativeId?: string | null
  assignedOperativeIds?: ReadonlyArray<string> | null
  assignedManagerId?: string | null
  assignedManagerIds?: ReadonlyArray<string> | null
}
type AssigneeRow = { id: string; email?: string | null }
type AssigneeAccount = { id: string; email?: string | null; isActive?: boolean | null }

/**
 * The accounts of a task's assignees, in roster order: an active account whose id is assigned, or whose email is the
 * email of an assigned `operatives` / `managers` row. Ids and emails are compared without letter case.
 */
export function taskAssigneeAccountIds(input: {
  task: TaskNoticeAssignment
  users: ReadonlyArray<AssigneeAccount>
  operatives?: ReadonlyArray<AssigneeRow> | null
  managers?: ReadonlyArray<AssigneeRow> | null
}): string[] {
  const task = input?.task ?? {}
  const assigned = new Set(
    [task.assignedOperativeId, ...(task.assignedOperativeIds ?? []), task.assignedManagerId, ...(task.assignedManagerIds ?? [])]
      .map(key)
      .filter(Boolean)
  )
  const emails = new Set(
    [...(input?.operatives ?? []), ...(input?.managers ?? [])]
      .filter((row) => row && assigned.has(key(row.id)))
      .map((row) => key(row.email))
      .filter(Boolean)
  )
  return (input?.users ?? [])
    .filter((user) => user && user.isActive !== false && (assigned.has(key(user.id)) || emails.has(key(user.email))))
    .map((user) => user.id)
}

function row(prefix: string, id: string, recipientUserId: string, title: string, message: string): BookingCreatedNoticeRow {
  return { id: notificationDocumentId(`${prefix}|${id}|${recipientUserId}`), title, message, dayKey: null, relatedId: id || null, recipientUserId }
}

/** "New Task Assigned", one row per assignee's account, never the person who created the task. */
export function taskCreatedNotices(input: {
  task: TaskNoticeAssignment & { id: string; title: string; createdBy?: string | null }
  actor: Parameters<typeof excludeActor>[1]
  roster: ReadonlyArray<NonNullable<NonNullable<Parameters<typeof excludeActor>[2]>[number]> & AssigneeAccount>
  operatives?: ReadonlyArray<AssigneeRow> | null
  managers?: ReadonlyArray<AssigneeRow> | null
}): BookingCreatedNoticeRow[] {
  const task = input?.task
  if (!task || !text(task.id)) return []
  const ids = taskAssigneeAccountIds({ task, users: input.roster, operatives: input.operatives, managers: input.managers })
  const message = `${task.createdBy || 'Someone'} assigned you a new task: ${task.title}`
  return excludeActor(ids, input.actor, input.roster).map((userId) =>
    row('taskCreated', task.id, userId, TASK_CREATED_NOTICE_TITLE, message)
  )
}

/**
 * "Task Completed" for the task's creator (`taskCompletedRecipients`), never the person who completed it. The name is
 * the stored `completedBy`, else the actor's (`noticePersonName`).
 */
export function taskCompletedNotices(input: {
  task: { id: string; title: string; createdBy?: string | null; createdByUserId?: string | null; completedBy?: string | null }
  actor: Parameters<typeof taskCompletedRecipients>[1]
  actorName?: Parameters<typeof noticePersonName>[0]
  roster: Parameters<typeof taskCompletedRecipients>[2]
}): BookingCreatedNoticeRow[] {
  const task = input?.task
  if (!task || !text(task.id)) return []
  const by = text(task.completedBy) ? task.completedBy : noticePersonName(input.actorName)
  const message = `${by} completed the task: ${task.title}`
  return taskCompletedRecipients(task, input.actor, input.roster).map((userId) =>
    row('taskCompleted', task.id, userId, TASK_COMPLETED_NOTICE_TITLE, message)
  )
}

/** "Deadline assigned" for each newly added assignee (`deadlineAssignedRecipients`). `previousAssigneeIds` as opened. */
export function deadlineAssignedNotices(input: {
  deadline: { id: string; title: string; assigneeUserIds: ReadonlyArray<string> }
  previousAssigneeIds?: ReadonlyArray<string> | null
  projectName: string
  createdBy: string
  actor: Parameters<typeof deadlineAssignedRecipients>[1]
  roster: Parameters<typeof deadlineAssignedRecipients>[2]
}): BookingCreatedNoticeRow[] {
  const deadline = input?.deadline
  if (!deadline || !text(deadline.id)) return []
  const before = new Set(input.previousAssigneeIds ?? [])
  const added = (deadline.assigneeUserIds ?? []).filter((id) => id && !before.has(id))
  if (added.length === 0) return []
  const message = `${input.createdBy} assigned you a deadline on ${input.projectName}: ${deadline.title}`
  return deadlineAssignedRecipients(added, input.actor, input.roster).map((userId) =>
    row('deadlineAssigned', deadline.id, userId, DEADLINE_ASSIGNED_NOTICE_TITLE, message)
  )
}
