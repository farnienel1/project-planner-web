import type { Project } from '@/types'
import { jobWorkStatus, workDocuments } from '@/lib/canonical'

export type WorkStatus = 'active' | 'upcoming' | 'completed' | 'inactive'

/**
 * The rulebook's `jobWorkStatus` (`workStatusOn`) on `now`'s day in the organisation zone — past end date is
 * completed, not overdue. Rulebook 1.21.0: the zone is required (never a London or browser default).
 */
export function deriveWorkStatus(
  project: Pick<Project, 'id' | 'isLive' | 'startDate' | 'endDate'>,
  now: Date,
  timeZone: string
): WorkStatus {
  return jobWorkStatus(project, now.getTime(), timeZone)
}

export function workStatusLabel(status: WorkStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'upcoming':
      return 'Upcoming'
    case 'completed':
      return 'Completed'
    case 'inactive':
      return 'Inactive'
  }
}

export function dedupeWorksById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

/**
 * Every project and small works document once: the rulebook's `workDocuments`. Two documents with the
 * same job number (two "C646"s) both stay, because bookings point at either.
 */
export function mergeProjectsAndSmallWorks(projects: Project[], smallWorks: Project[]): Project[] {
  return workDocuments(projects, smallWorks)
}
