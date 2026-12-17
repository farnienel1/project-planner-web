/**
 * Rulebook 1.124.0 §23 (Android P24): the Home overview metrics an admin chooses, the Home figures shown, the
 * "Heads up" / "On track" line, the warnings label, and the words of each "Up next" row. Before 1.124.0 these lived in
 * iOS Swift (`HomeOverviewCustomization`, `HomeView`, `HomeUpNextSupport`) and web `lib/home`. Where the two differed,
 * the website's words are kept (owner decision 14 Dec); the figures come from `homeOverviewMetrics` / `homeUpNextRows`.
 */
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { bookingJobLabel } from './bookings'
import { calendarDayOfDayKey, ENGLISH_MONTH_NAMES, ENGLISH_WEEKDAY_NAMES } from './englishText'
import { idKey } from './personIds'
import { monthDayOrdinal } from './timesheetSubmission'
import { rosterPersonName } from './userRosterSegment'

export const HOME_OVERVIEW_METRIC_IDS = [
  'tasksDueTodayPersonal',
  'tasksDueWeekPersonal',
  'warnings',
  'operativesOnSite',
  'managersOnSite',
  'operativesOnAL',
  'managersOnAL',
  'outstandingTasksAllUsers',
] as const
export type HomeOverviewMetricId = (typeof HOME_OVERVIEW_METRIC_IDS)[number]

/** The titles in the "Dashboard metrics" picker. */
export const HOME_OVERVIEW_CATALOG_TITLES: Record<HomeOverviewMetricId, string> = {
  tasksDueTodayPersonal: 'Tasks Due Today (My Tasks)',
  tasksDueWeekPersonal: 'Tasks Due This Week (My Tasks)',
  warnings: 'Warnings',
  operativesOnSite: 'People on Site (Operatives + Managers)',
  managersOnSite: 'Managers on Site',
  operativesOnAL: 'Operatives on AL',
  managersOnAL: 'Managers on AL',
  outstandingTasksAllUsers: 'Open Tasks (All Users)',
}

/** The titles on the Home figures. */
export const HOME_OVERVIEW_PILL_TITLES: Record<HomeOverviewMetricId, string> = {
  tasksDueTodayPersonal: 'Tasks Due Today',
  tasksDueWeekPersonal: 'Tasks Due This Week',
  warnings: 'Warnings',
  operativesOnSite: 'People on Site',
  managersOnSite: 'Managers on Site',
  operativesOnAL: 'Operatives on AL',
  managersOnAL: 'Managers on AL',
  outstandingTasksAllUsers: 'Open Tasks (All Users)',
}

export const DEFAULT_ADMIN_OVERVIEW_METRICS: readonly HomeOverviewMetricId[] = ['tasksDueTodayPersonal', 'tasksDueWeekPersonal', 'warnings']
export const HOME_OVERVIEW_METRICS_MAX = 3

/** The device key the chosen metrics are kept under (per signed-in account). */
export function homeOverviewMetricsStorageKey(uid: unknown): string {
  const id = typeof uid === 'string' && uid.trim() ? uid.trim() : 'anonymous'
  return `homeOverviewMetrics.v1.${id}`
}

/** An admin's chosen metrics from the stored list: known ids once each, at most 3; none → the default. */
export function homeOverviewChosenMetrics(stored: ReadonlyArray<unknown> | null | undefined): HomeOverviewMetricId[] {
  const out: HomeOverviewMetricId[] = []
  for (const value of stored || []) {
    const id = typeof value === 'string' ? value.trim() : ''
    if ((HOME_OVERVIEW_METRIC_IDS as readonly string[]).includes(id) && !out.includes(id as HomeOverviewMetricId)) out.push(id as HomeOverviewMetricId)
  }
  return out.length ? out.slice(0, HOME_OVERVIEW_METRICS_MAX) : [...DEFAULT_ADMIN_OVERVIEW_METRICS]
}

export type HomeOverviewFigures = {
  tasksDueToday: number
  tasksDueThisWeek: number
  tasksOverdue: number
  outstandingTasksAllUsers: number
  managersOnSiteToday: number
  peopleOnSiteToday: number
  operativesOnALToday: number
  managersOnALToday: number
}

/** One metric's number: "People on Site" is everyone on site today (`peopleOnSiteToday`); warnings is `warningsCount` (null while scanning). */
export function homeOverviewMetricValue(id: HomeOverviewMetricId, figures: HomeOverviewFigures, warningsCount: number | null): number | null {
  switch (id) {
    case 'tasksDueTodayPersonal':
      return figures.tasksDueToday
    case 'tasksDueWeekPersonal':
      return figures.tasksDueThisWeek
    case 'warnings':
      return warningsCount
    case 'operativesOnSite':
      return figures.peopleOnSiteToday
    case 'managersOnSite':
      return figures.managersOnSiteToday
    case 'operativesOnAL':
      return figures.operativesOnALToday
    case 'managersOnAL':
      return figures.managersOnALToday
    case 'outstandingTasksAllUsers':
      return figures.outstandingTasksAllUsers
  }
}

export type HomeOverviewPill = { id: string; title: string; value: number | null }

/**
 * The three Home figures: an operative — Tasks Due Today, Tasks Due This Week, My Tasks Overdue; an admin — their
 * chosen metrics (`homeOverviewChosenMetrics`); anyone else — Tasks Due Today, Tasks Due This Week and "Open Tasks (My
 * Tasks)" (`assignedTasksCount`).
 */
export function homeOverviewPills(input: {
  operative: boolean
  admin: boolean
  chosen?: ReadonlyArray<unknown> | null
  figures: HomeOverviewFigures
  warningsCount: number | null
  assignedTasksCount: number
}): HomeOverviewPill[] {
  const f = input.figures
  if (input.operative) {
    return [
      { id: 'tasksDueToday', title: 'Tasks Due Today', value: f.tasksDueToday },
      { id: 'tasksDueThisWeek', title: 'Tasks Due This Week', value: f.tasksDueThisWeek },
      { id: 'tasksOverdue', title: 'My Tasks Overdue', value: f.tasksOverdue },
    ]
  }
  if (input.admin) {
    return homeOverviewChosenMetrics(input.chosen).map((id) => ({
      id,
      title: HOME_OVERVIEW_PILL_TITLES[id],
      value: homeOverviewMetricValue(id, f, input.warningsCount),
    }))
  }
  return [
    { id: 'tasksDueToday', title: 'Tasks Due Today', value: f.tasksDueToday },
    { id: 'tasksDueThisWeek', title: 'Tasks Due This Week', value: f.tasksDueThisWeek },
    { id: 'assignedTasks', title: 'Open Tasks (My Tasks)', value: input.assignedTasksCount },
  ]
}

/** "Heads up" when any shown figure that asks for attention is above 0 (tasks due, overdue, warnings, all users' open tasks); else "On track". */
export function homeTodayStatus(pills: ReadonlyArray<HomeOverviewPill>): 'Heads up' | 'On track' {
  const attention = new Set(['tasksDueToday', 'tasksDueThisWeek', 'tasksOverdue', 'tasksDueTodayPersonal', 'tasksDueWeekPersonal', 'warnings', 'outstandingTasksAllUsers'])
  return pills.some((pill) => attention.has(pill.id) && (pill.value ?? 0) > 0) ? 'Heads up' : 'On track'
}

/** The warnings label (website words): "Scanning…" while the scan runs, "All clear", else "N active". */
export function homeWarningsStatusLabel(count: number | null | undefined): string {
  if (count == null) return 'Scanning…'
  if (count === 0) return 'All clear'
  return `${count} active`
}

/** "Monday 11th May": an "Up next" day heading (fixed English words, the organisation's day). '' for a bad key. */
export function homeUpNextDayHeading(dayKey: string): string {
  const day = calendarDayOfDayKey(dayKey)
  if (!day) return ''
  const js = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()
  return `${ENGLISH_WEEKDAY_NAMES[js === 0 ? 6 : js - 1]} ${monthDayOrdinal(day.d)} ${ENGLISH_MONTH_NAMES[day.m - 1]}`
}

const SLOT_NAMES: Record<string, string> = { AM: 'AM', PM: 'PM', FULL_DAY: 'Full day', 'FULL DAY': 'Full day', CUSTOM_HOURS: 'Custom', CUSTOM: 'Custom' }

/**
 * A manager schedule row of "Up next": the place (`managerSiteBookingDisplayTitle`: "Office", "Working from home",
 * "Site survey", a custom name else "Custom location", the job's site name else "Project" / "Small work") and
 * "{start} · {time range}" — with no clock times, the slot ("AM", "PM", "Full day", "Custom").
 */
export function homeUpNextManagerRowText(input: {
  booking: { locationType?: string | null; locationId?: string | null; customLocationName?: string | null; timeSlot?: unknown }
  siteNameByJobId: Record<string, string>
  startText: string
  timeRange: string
}): { title: string; subtitle: string } {
  const raw = String(input.booking.timeSlot ?? '').trim().toUpperCase()
  const slot = input.timeRange || SLOT_NAMES[raw] || String(input.booking.timeSlot ?? '')
  return {
    title: managerSiteBookingDisplayTitle(input.booking, new Map(Object.entries(input.siteNameByJobId || {}))),
    subtitle: `${input.startText} · ${slot}`,
  }
}

/**
 * A labour row of "Up next": the job's site name ("Scheduled work" for a job with no name; `bookingJobLabel` for a
 * missing job) and "{start} · {job number} · {booked by}", empty parts left out. `bookedByName` is the booker's name
 * ("First Surname", else the part of their email before "@") when `bookedBy` is a user id; a stored name or email
 * (1.123.0) is shown as stored.
 */
export function homeUpNextLabourRowText(input: {
  job: { siteName?: string | null; jobNumber?: string | null } | null
  startText: string
  bookedByName: string
}): { title: string; subtitle: string } {
  const title = bookingJobLabel(input.job ? String(input.job.siteName ?? '').trim() || 'Scheduled work' : null)
  const subtitle = [input.startText, String(input.job?.jobNumber ?? '').trim(), input.bookedByName.trim()].filter(Boolean).join(' · ')
  return { title, subtitle }
}

/**
 * Rulebook 1.127.0 §23 (P213): who booked an "Up next" row. `bookedBy` is a name or email as stored (1.123.0), or on an
 * older booking a users id: then that person's name, else the part of their email before "@". '' for an id nobody has.
 */
export function homeUpNextBookerName(
  bookedBy: unknown,
  users: ReadonlyArray<{ id?: unknown; email?: unknown; formerUserIds?: unknown; [key: string]: unknown }> | null | undefined
): string {
  const stored = typeof bookedBy === 'string' ? bookedBy.trim() : ''
  const key = idKey(stored)
  if (!key) return ''
  const people = Array.isArray(users) ? users.filter(Boolean) : []
  const user =
    people.find((row) => idKey(row.id) === key) ??
    people.find((row) => Array.isArray(row.formerUserIds) && row.formerUserIds.some((id: unknown) => idKey(id) === key))
  if (!user) return /[\s@]/.test(stored) ? stored : ''
  return rosterPersonName(user as Parameters<typeof rosterPersonName>[0]) || String(user.email ?? '').trim().split('@')[0]
}
