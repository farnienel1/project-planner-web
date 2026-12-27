/**
 * iOS parity source: Views/HomeOverviewCustomization.swift, Views/HomeView.swift HomeOverviewMetrics
 * Spec: docs/ios-parity/IOS_APP_BLUEPRINT.md §3.4, §6.18
 */

import type { Booking, HolidayBooking, Manager, Operative, ProjectTask, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { homeOverviewMetrics, rosterAliasIdsFor, type DailyOverviewScope } from '@/lib/canonical'
import { holidayBookingDayKeys } from '@/lib/annualLeave/holidayDayKeys'

// Rulebook 1.124.0 §23 (P24): the metric catalogue is the rulebook's.
import {
  DEFAULT_ADMIN_OVERVIEW_METRICS as RULEBOOK_DEFAULT_ADMIN_OVERVIEW_METRICS,
  homeOverviewChosenMetrics,
  homeOverviewMetricValue,
  homeOverviewMetricsStorageKey,
  type HomeOverviewMetricId as HomeOverviewMetricID,
} from '@/lib/canonical/homeCards'
export {
  HOME_OVERVIEW_METRIC_IDS,
  HOME_OVERVIEW_CATALOG_TITLES,
  HOME_OVERVIEW_PILL_TITLES,
  homeOverviewMetricsStorageKey,
} from '@/lib/canonical/homeCards'
export type { HomeOverviewMetricID }
export const DEFAULT_ADMIN_OVERVIEW_METRICS: HomeOverviewMetricID[] = [...RULEBOOK_DEFAULT_ADMIN_OVERVIEW_METRICS]

export interface HomeOverviewMetrics {
  liveProjectCount: number
  tasksDueToday: number
  tasksDueThisWeek: number
  tasksOverdue: number
  outstandingTasksAllUsers: number
  operativesOnSiteToday: number
  managersOnSiteToday: number
  peopleOnSiteToday: number
  operativesOnALToday: number
  managersOnALToday: number
}

/**
 * Rulebook 1.23.0 §23 `homeOverviewMetrics`: the figures on the organisation-zone day, each person once under all
 * their ids. This only maps the web stores to the rulebook's plain rows.
 */
export function computeHomeOverviewMetrics(params: {
  tasks: ProjectTask[]
  userId?: string | null
  userEmail?: string | null
  operatives: Operative[]
  managers: Manager[]
  bookings: Booking[]
  managerBookings: ManagerSiteBooking[]
  holidays: HolidayBooking[]
  organizationUsers: User[]
  /** The roster's map of folded same-email accounts (`userIdAliases`), so a person's bookings and leave are one person's. */
  userIdAliases?: Readonly<Record<string, string>> | null
  liveProjectCount: number
  timeZone: string
  now?: Date
  /**
   * Rulebook 1.33.0 §6 / §23: the viewer's Daily Overview scope (`orgDailyOverviewScope`). On site and on leave count
   * only a manager's own team, like their Daily Overview; admins everyone. Missing → everyone.
   */
  scope?: DailyOverviewScope | null
  /** Rulebook 1.53.0 (B7): the region's bank holidays (day keys); a bank holiday inside a leave record is not leave. */
  bankHolidayDayKeys?: readonly string[] | null
}): HomeOverviewMetrics {
  const now = params.now ?? new Date()
  const metrics = homeOverviewMetrics({
    nowMs: now.getTime(),
    timeZone: params.timeZone,
    viewer: { id: params.userId ?? null, email: params.userEmail ?? null },
    roster: params.organizationUsers.map((user) => ({
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      surname: user.surname,
      isActive: user.isActive,
      passwordSet: user.passwordSet,
      role: user.role ?? null,
      isSuperAdmin: user.isSuperAdmin ?? null,
      permissions: (user.permissions ?? null) as unknown as Record<string, unknown> | null,
      formerUserIds: user.formerUserIds ?? [],
      sameEmailUserIds: rosterAliasIdsFor(user.id, params.userIdAliases),
    })),
    operatives: params.operatives.map((row) => ({ id: row.id, email: row.email ?? null, isActive: row.isActive ?? null })),
    managers: params.managers.map((row) => ({ id: row.id, email: row.email ?? null })),
    tasks: params.tasks.map((task) => ({
      status: task.status,
      dueDate: task.dueDate ?? null,
      assignedOperativeId: task.assignedOperativeId ?? null,
      assignedOperativeIds: task.assignedOperativeIds ?? [],
      assignedManagerId: task.assignedManagerId ?? null,
      assignedManagerIds: task.assignedManagerIds ?? [],
    })),
    bookings: params.bookings.map((booking) => ({
      operativeId: booking.operativeId,
      date: booking.date,
      status: String(booking.status ?? ''),
    })),
    managerSiteBookings: params.managerBookings.map((booking) => ({
      userId: booking.userId,
      date: booking.date,
      locationType: booking.locationType,
    })),
    holidays: params.holidays.map((holiday) => {
      const { startDayKey, endDayKey } = holidayBookingDayKeys(holiday, params.timeZone)
      return { userId: holiday.userId ?? null, operativeId: holiday.operativeId ?? null, startDayKey, endDayKey, status: holiday.status }
    }),
    scope: params.scope ?? null,
    nonWorkingDayKeys: params.bankHolidayDayKeys ? [...params.bankHolidayDayKeys] : [],
  })
  return {
    liveProjectCount: params.liveProjectCount,
    tasksDueToday: metrics.tasksDueToday,
    tasksDueThisWeek: metrics.tasksDueThisWeek,
    tasksOverdue: metrics.tasksOverdue,
    outstandingTasksAllUsers: metrics.outstandingTasksAllUsers,
    operativesOnSiteToday: metrics.operativesOnSiteToday,
    managersOnSiteToday: metrics.managersOnSiteToday,
    peopleOnSiteToday: metrics.peopleOnSiteToday,
    operativesOnALToday: metrics.operativesOnALToday,
    managersOnALToday: metrics.managersOnALToday,
  }
}

/** Rulebook 1.124.0 §23 (P24): `homeOverviewMetricValue`. */
export function metricValue(
  id: HomeOverviewMetricID,
  metrics: HomeOverviewMetrics,
  warningCount: number
): number {
  return homeOverviewMetricValue(id, metrics, warningCount) ?? 0
}

export function loadSavedOverviewMetrics(uid: string): HomeOverviewMetricID[] {
  if (typeof window === 'undefined') return DEFAULT_ADMIN_OVERVIEW_METRICS
  try {
    const raw = window.localStorage.getItem(homeOverviewMetricsStorageKey(uid))
    if (!raw) return DEFAULT_ADMIN_OVERVIEW_METRICS
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return DEFAULT_ADMIN_OVERVIEW_METRICS
    // Rulebook 1.124.0 §23 (P24): known ids once each, at most 3, none → the default.
    return homeOverviewChosenMetrics(parsed)
  } catch {
    return DEFAULT_ADMIN_OVERVIEW_METRICS
  }
}

export function saveOverviewMetrics(uid: string, ids: HomeOverviewMetricID[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(homeOverviewMetricsStorageKey(uid), JSON.stringify(ids.slice(0, 3)))
  } catch {
    /* storage is full or blocked: the choice holds on this page */
  }
}
