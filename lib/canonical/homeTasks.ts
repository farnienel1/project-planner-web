/**
 * Rulebook 1.126.0 §23, §34 (P208, P209 from the Android chat): the Home Tasks count and the 500-task limit on a job.
 * Owner decisions 16 Dec 2026: every app shows the iPhone's count, and every app refuses task 501 on a job and shows
 * admins the banner (the website had the banner but no refusal; the iPhone's banner left small works out). Plain JSON in and out.
 */

import { isTaskCompleted } from './dueDates'
import {
  qualificationExpiryCount,
  taskViewerIdKeys,
  tasksAssignedToViewer,
  type HomeOverviewInput,
  type HomeOverviewTask,
  type QualificationExpiryCountInput,
} from './homeOverview'
import { leaveDecisionQueue } from './leaveRequests'
import { permissionLevelOf } from './permissionLevels'
import { idKey } from './personIds'

export type HomePendingTasks = {
  /** The figure on the chip. */
  count: number
  /** "5 pending". */
  label: string
  ownOpenTasks: number
  /** Admins and managers: leave and cancellation requests they may decide. 0 for an operative. */
  leaveRequests: number
  /** Operatives: their own expired and expiring qualifications. 0 for everyone else. */
  qualifications: number
}

/**
 * The Home Tasks count: the person's own open tasks (`tasksAssignedToViewer`, no due date included), plus — for an
 * operative — their own qualifications expired or expiring within a month (`qualificationExpiryCount`), or — for everyone
 * else — the leave requests they may decide (`leaveDecisionQueue`).
 */
export function homePendingTasks(
  input: Pick<HomeOverviewInput, 'viewer' | 'roster' | 'operatives' | 'managers'> & {
    /** The signed-in person's users document (their level). */
    user: unknown
    tasks?: ReadonlyArray<HomeOverviewTask> | null
    /** The arguments of `leaveDecisionQueue`. */
    leave?: {
      viewer: Parameters<typeof leaveDecisionQueue>[0]
      requests: Parameters<typeof leaveDecisionQueue>[1]
      roster: Parameters<typeof leaveDecisionQueue>[2]
    } | null
    /** The input of `qualificationExpiryCount`; `operativeIds` is worked out here (the person's own rows). */
    qualifications?: Omit<QualificationExpiryCountInput, 'operativeIds'> | null
  }
): HomePendingTasks {
  const people = { viewer: input.viewer, roster: input.roster, operatives: input.operatives, managers: input.managers }
  const ownOpenTasks = tasksAssignedToViewer({ ...people, tasks: input.tasks }).filter((task) => !isTaskCompleted(task)).length
  const operative = Boolean(input.user) && permissionLevelOf(input.user) === 'operative'
  const leaveRequests =
    !operative && input.leave ? leaveDecisionQueue(input.leave.viewer, input.leave.requests, input.leave.roster).length : 0
  const qualifications =
    operative && input.qualifications
      ? qualificationExpiryCount({ ...input.qualifications, operativeIds: taskViewerIdKeys(people) }).total
      : 0
  const count = ownOpenTasks + leaveRequests + qualifications
  return { count, label: `${count} pending`, ownOpenTasks, leaveRequests, qualifications }
}

// MARK: - The task limit

/** The most tasks one project or small works may hold, completed ones included. */
export const JOB_TASK_LIMIT = 500
export const JOB_TASK_LIMIT_MESSAGE = 'Task limit reached. Please delete the first 50 completed tasks to clear some space.'
export const HOME_TASK_LIMIT_TITLE = 'Task limit reached'
export const HOME_TASK_LIMIT_ROWS_MAX = 3

type JobTask = { projectId?: string | null }

/**
 * Why a new task cannot be added to this job, or null. `tasks` is every task of the organisation (or of the job), never
 * only the ones the person may see. An edit of a stored task is never refused.
 */
export function jobTaskLimitError(jobId: string, tasks: ReadonlyArray<JobTask> | null | undefined): string | null {
  const key = idKey(jobId)
  if (!key) return null
  return (tasks || []).filter((task) => task && idKey(task.projectId) === key).length >= JOB_TASK_LIMIT
    ? JOB_TASK_LIMIT_MESSAGE
    : null
}

export type HomeTaskLimitBanner = {
  title: string
  /** One line per job, the first `HOME_TASK_LIMIT_ROWS_MAX` in the order given. */
  rows: Array<{ jobId: string; text: string }>
  /** "And 2 more projects...", or null. */
  moreText: string | null
}

/**
 * The Home banner for jobs at the limit: admins and super admins only (they are who may delete tasks), and only while a
 * project or small works holds `JOB_TASK_LIMIT` tasks or more. Null: no banner (also while the person is not known).
 */
export function homeTaskLimitBanner(input: {
  user: unknown
  jobs: ReadonlyArray<{ id: string; jobNumber?: string | null }> | null | undefined
  /** Every task of the organisation. */
  tasks: ReadonlyArray<JobTask> | null | undefined
}): HomeTaskLimitBanner | null {
  if (!input?.user || permissionLevelOf(input.user) !== 'admin') return null
  const counts = new Map<string, number>()
  for (const task of input.tasks || []) {
    const key = idKey(task?.projectId)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const seen = new Set<string>()
  const full = (input.jobs || []).filter((job) => {
    const key = idKey(job?.id)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return (counts.get(key) ?? 0) >= JOB_TASK_LIMIT
  })
  if (full.length === 0) return null
  const more = full.length - HOME_TASK_LIMIT_ROWS_MAX
  return {
    title: HOME_TASK_LIMIT_TITLE,
    rows: full.slice(0, HOME_TASK_LIMIT_ROWS_MAX).map((job) => ({
      jobId: job.id,
      text: `${String(job.jobNumber ?? '').trim() || 'No job number'}: Delete first 50 completed tasks to clear some space`,
    })),
    moreText: more > 0 ? `And ${more} more project${more === 1 ? '' : 's'}...` : null,
  }
}
