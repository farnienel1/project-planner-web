/**
 * iOS parity: Core/TimesheetWeeklyReportOverrideBuilder.swift
 *
 * Builds `weeklyReportOverride` on a fully approved timesheet. The first
 * approval snapshots labour from live bookings. Later saves keep those lines
 * and only re-apply payrollLineReviews plus the current price work and expenses.
 */
import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { MyScheduleOptions, OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_MY_SCHEDULE, DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { isTimesheetFullyApproved, userTimesheetSelfSigned } from '@/lib/timesheets/timesheetApprovalPolicy'
import { draftStoredExported } from '@/lib/timesheets/timesheetAdjustments'
import { bookingIdFromLineId } from '@/lib/timesheets/payrollLineBookingLookup'
import { collectTimesheetPayroll, type TimesheetPayrollLineItem } from '@/lib/timesheets/timesheetPayrollCollector'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import { userIdsSharingEmail } from '@/lib/timesheets/timesheetWeekUtils'
import type { PayrollTimePolicyState } from '@/lib/canonical'
import {
  timesheetSignedSnapshot,
  type TimesheetPayrollLine,
  type TimesheetSignedCopy,
  type TimesheetSnapshotMoneyLine,
} from '@/lib/canonical/timesheetPayrollLines'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type {
  TimesheetDraft,
  TimesheetManagerDecision,
  WeeklyReportLabourLine,
  WeeklyReportMoneyLine,
  WeeklyReportOverride,
} from '@/lib/timesheets/timesheetDraft'

export type WeeklyReportOverrideInput = {
  draft: TimesheetDraft
  user: User
  /** The organisation roster: `timesheetSelfSigned(user, roster)` reads active line managers from it. */
  users?: ReadonlyArray<User>
  viewer?: User | null
  weekStart: Date
  weekEnd: Date
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  operatives: Operative[]
  projects: Project[]
  smallWorks: Project[]
  history?: OperativeDayRateHistoryCollection
  /**
   * The person's same-email users ids (`userIdsSharingEmail`). Missing: worked out from `users`, exactly as every
   * screen does (17 Nov fix: the period page and Export left it out, so a booking filed under a same-email document was
   * on the screen but never in the signed snapshot — the invoice and the timesheet PDF lost it).
   */
  aliasUserIds?: string[]
  payrollPolicy?: OrgPayrollTimePolicy
  payrollPolicyPrior?: OrgPayrollTimePolicy | null
  payrollPolicyEffectiveFrom?: string | null
  /** Rulebook 1.19.0: the whole working-hours state; each day is priced under the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  scheduleOptions?: MyScheduleOptions
  timeZone?: string
  /**
   * Rulebook 1.47.0 §8 (`signedTimesheetActions(...).rebuildSnapshot`): the sheet's bookings changed since it was signed
   * and it is being signed (counter-signed) again — build the snapshot afresh from the live bookings, with the new
   * signatures. Never for an exported sheet (it stays frozen). Any other save keeps the stored lines.
   */
  rebuildSnapshot?: boolean
  /**
   * Rulebook 1.76.0 §8 (owner answer 23 Nov, b): the signed price work and expense rows are taken afresh from the decided
   * entries only when the line manager signs (counter-signs) the sheet, never on any other save. A review written after
   * the counter-signature (Make changes) then reads as a change waiting for the line manager
   * (`timesheetSignedEntriesChangedSinceSignOff`) until they sign it off again. Late extra rows are always refreshed.
   */
  refreshSignedMoney?: boolean
}

function personName(user: User | null | undefined): string {
  if (!user) return ''
  const name = `${user.firstName || ''} ${user.surname || ''}`.trim()
  return name || user.email || user.id
}

function payrollSummaryFor(input: WeeklyReportOverrideInput) {
  return collectTimesheetPayroll({
    user: input.user,
    bookings: input.bookings,
    managerSiteBookings: input.managerSiteBookings,
    operatives: input.operatives,
    projects: input.projects,
    smallWorks: input.smallWorks,
    periodStart: input.weekStart,
    periodEnd: input.weekEnd,
    payrollPolicy: input.payrollPolicy || DEFAULT_PAYROLL_POLICY,
    payrollPolicyPrior: input.payrollPolicyPrior,
    payrollPolicyEffectiveFrom: input.payrollPolicyEffectiveFrom,
    payrollPolicyState: input.payrollPolicyState,
    timeZone: input.timeZone,
    history: input.history || emptyDayRateHistory(),
    scheduleOptions: input.scheduleOptions || DEFAULT_MY_SCHEDULE,
    aliasUserIds: input.aliasUserIds ?? userIdsSharingEmail(input.user, [...(input.users ?? [])]),
  })
}

/** The rulebook's signed copy in web's shape (Dates for the instants). */
function webOverride(copy: TimesheetSignedCopy): WeeklyReportOverride {
  const money = (row: TimesheetSnapshotMoneyLine): WeeklyReportMoneyLine => {
    const { dateMs, ...rest } = row
    return { ...rest, date: new Date(dateMs) } as WeeklyReportMoneyLine
  }
  return {
    approvedAt: new Date(copy.approvedAtMs),
    approvedByUserId: copy.approvedByUserId,
    approvedByName: copy.approvedByName,
    selfSigned: copy.selfSigned,
    lines: copy.lines.map((row) => {
      const { dateMs, ...rest } = row
      return { ...rest, date: new Date(dateMs) } as unknown as WeeklyReportLabourLine
    }),
    priceWork: copy.priceWork.map(money),
    expenses: copy.expenses.map(money),
  }
}

/**
 * Write or clear `weeklyReportOverride`. Rulebook 1.136.0 (P232): a thin wrapper over the rulebook's
 * `timesheetSignedSnapshot` (moved from here unchanged). Existing labour lines are not rebuilt from bookings (1.47.0:
 * unless re-signed after a booking change, `rebuildSnapshot`; 1.43.0: a snapshot frozen empty is repaired).
 */
export function applyWeeklyReportOverride(input: WeeklyReportOverrideInput): TimesheetDraft {
  const existing = input.draft.weeklyReportOverride
  // The collector runs only when the rulebook may build labour lines from it (a first snapshot, a re-sign after a
  // booking change, or the repair of a snapshot frozen with no labour lines), as before the move.
  const needsLines = !existing || (!input.draft.exportedAt && (input.rebuildSnapshot === true || existing.lines.length === 0))
  const fullyApproved = isTimesheetFullyApproved(input.draft, input.user, input.users ?? [])
  const lines = fullyApproved && needsLines ? payrollSummaryFor(input).lineItems : []
  const snapshot = timesheetSignedSnapshot({
    sheet: input.draft as unknown as Record<string, unknown>,
    lines: lines.map((line) => rulebookLineFromItem(line, input.managerSiteBookings)),
    approver: input.viewer ? { userId: input.viewer.id, name: personName(input.viewer) } : null,
    person: { id: input.user.id, name: personName(input.user) },
    approvedAtMs: Date.now(),
    selfSigned: userTimesheetSelfSigned(input.user, input.users ?? []),
    policyState: input.payrollPolicyState ?? {
      current: input.payrollPolicy || DEFAULT_PAYROLL_POLICY,
      prior: input.payrollPolicyPrior ?? null,
      effectiveFrom: input.payrollPolicyEffectiveFrom ?? null,
      scheduled: null,
    },
    timeZone: input.timeZone || organizationZoneOr(),
    exportedAtStored: draftStoredExported(input.draft),
    rebuildSnapshot: input.rebuildSnapshot === true,
    refreshSignedMoney: input.refreshSignedMoney === true,
  })
  if (!snapshot) {
    if (!existing) return input.draft
    return { ...input.draft, weeklyReportOverride: null }
  }
  if (snapshot.unchanged) return input.draft
  return { ...input.draft, weeklyReportOverride: webOverride(snapshot.signedCopy) }
}

/** A web line item in the rulebook's line shape; a manager site booking's place kind from its document. */
function rulebookLineFromItem(line: TimesheetPayrollLineItem, managerSiteBookings: ReadonlyArray<ManagerSiteBooking>): TimesheetPayrollLine {
  const { date, bookingCreatedAt, bookingUpdatedAt, ...rest } = line
  const bookingId = line.id.startsWith('mgr-') ? bookingIdFromLineId(line.id) : null
  const booking = bookingId ? managerSiteBookings.find((row) => row.id === bookingId) : undefined
  return {
    ...rest,
    dayKey: line.dayKey ?? '',
    dateMs: date.getTime(),
    ...(bookingCreatedAt ? { bookingCreatedAtMs: bookingCreatedAt.getTime() } : {}),
    ...(bookingUpdatedAt ? { bookingUpdatedAtMs: bookingUpdatedAt.getTime() } : {}),
    ...(booking?.locationType ? { locationType: booking.locationType } : {}),
  }
}
