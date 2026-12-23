/**
 * The Weekly Report's approved-timesheet feed. The rule is the rulebook's (1.22.0, §7):
 * `mergeTimesheetFeedWeeks`, `timesheetFeedCovers` (iOS calls `weeklyReportTimesheetFeed`). This file only adapts the web types.
 */
import {
  mergeTimesheetFeedWeeks,
  timesheetFeedCovers as canonicalTimesheetFeedCovers,
} from '@/lib/canonical/weeklyReportTimesheetFeed'
import type { WeeklyReportOverride } from '@/lib/timesheets/timesheetDraft'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type ApprovedTimesheetWeek = {
  userId: string
  personName: string
  role: string
  trade: string
  weekStart: Date
  weekEnd: Date
  override: WeeklyReportOverride
  /**
   * Rulebook 1.45.0 §8: how many pieces of evidence each price work or expense entry carries, keyed by entry id
   * (`normalizeDocumentId`), from the person's sheets. The signed snapshot's money lines keep the entry ids.
   */
  evidenceCounts?: Record<string, number>
}

type WeekPerson = {
  id: string
  email?: string
}

/**
 * Rulebook 1.22.0 (§7): one approved week per person (`mergeTimesheetFeedWeeks`). Two user documents can share an
 * email; identical booking lines are counted once and hours on only one account stay.
 */
export function mergeDuplicatePersonWeeks(
  weeks: ApprovedTimesheetWeek[],
  people: WeekPerson[],
  timeZone: string = organizationZoneOr()
): ApprovedTimesheetWeek[] {
  return mergeTimesheetFeedWeeks(weeks, people, timeZone)
}

/** Rulebook 1.22.0 (§7): `timesheetFeedCovers`. */
export function timesheetFeedCovers(
  weeks: ApprovedTimesheetWeek[],
  userId: string | string[] | undefined,
  day: Date,
  timeZone: string = organizationZoneOr()
): boolean {
  return canonicalTimesheetFeedCovers(weeks, userId ?? null, day, timeZone)
}
