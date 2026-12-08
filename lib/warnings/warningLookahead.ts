import {
  clashScanDays,
  coverageWindow,
  invoicingPeriod,
  parsePaymentRunDateRanges,
  unbookedScanDays,
  type CoverageFallbackReason,
} from '@/lib/canonical'
import {
  DEFAULT_INVOICING,
  DEFAULT_WARNING_DETECTION,
  type OrgInvoicingSettings,
  type OrgWarningDetectionSettings,
} from '@/lib/settings/organizationSettings'
import {
  addLondonDays,
  dateFromDayKey,
  dayKey,
  startOfLondonWeek,
  londonMidnight,
} from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

function periodFromCanonical(
  referenceDate: Date,
  invoicing: OrgInvoicingSettings,
  timeZone: string
) {
  const window = invoicingPeriod({
    referenceIso: referenceDate.toISOString(),
    timeZone,
    paymentRunMode: invoicing.paymentRunMode,
    ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: invoicing.paymentRunDateRanges }),
    recurringRunStartDay: invoicing.recurringRunStartDay,
    recurringRunEndDay: invoicing.recurringRunEndDay,
  })
  return {
    start: dateFromDayKey(window.startDayKey, timeZone),
    end: dateFromDayKey(window.endDayKey, timeZone),
  }
}

/** Friday of the current organisation week. Saturday and Sunday are the include-weekends toggle. */
export function endOfWorkingWeek(referenceDate: Date): Date {
  return addLondonDays(startOfLondonWeek(referenceDate), 4)
}

export type InvoicingPeriodRange = {
  start: Date
  end: Date
}

export type WarningCoverageWindow = {
  start: Date
  end: Date
  /** Inclusive. Do not add a day to make this exclusive — the scan already includes this day. */
  startDayKey: string
  endDayKey: string
  /** Set when "Set number of days" had no usable N and 7 days were used (`coverageWindow`). */
  fallbackReason?: CoverageFallbackReason
}

/** Current invoicing / payment run period containing the reference date (org-country zone). */
export function computeInvoicingPeriod(
  referenceDate: Date,
  invoicing: OrgInvoicingSettings,
  timeZone: string = organizationZoneOr()
): InvoicingPeriodRange {
  return periodFromCanonical(londonMidnight(referenceDate, timeZone), invoicing, timeZone)
}

/**
 * Inclusive scan window matching iOS OrgWarningDetectionSettings.coverageStart/End.
 * - numberOfDays: today … today+(N-1)
 * - Full week: Monday … Friday of the current week (past days included). Weekends stay off unless include-weekends is on.
 * - Invoicing period: payment-run segment containing today (past days included)
 */
export function computeWarningCoverageWindow(
  referenceDate: Date,
  warningDetection: OrgWarningDetectionSettings,
  invoicing?: OrgInvoicingSettings,
  timeZone: string = organizationZoneOr()
): WarningCoverageWindow {
  const settings = invoicing ?? DEFAULT_INVOICING
  const window = coverageWindow({
    referenceIso: referenceDate.toISOString(),
    timeZone,
    clashLookaheadMode: warningDetection.clashLookaheadMode,
    clashLookaheadDays: warningDetection.clashLookaheadDays,
    paymentRunMode: settings.paymentRunMode,
    ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: settings.paymentRunDateRanges }),
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
  })
  const result: WarningCoverageWindow = {
    start: dateFromDayKey(window.startDayKey, timeZone),
    end: dateFromDayKey(window.endDayKey, timeZone),
    startDayKey: window.startDayKey,
    endDayKey: window.endDayKey,
  }
  if (window.fallbackReason) result.fallbackReason = window.fallbackReason
  return result
}

/**
 * The unbooked-labour scan window: the rulebook's `unbookedScanDays` (Full week with include-weekends on runs to
 * Sunday; every other mode keeps `coverageWindow`). Which weekend days count is still decided per day by
 * `unbookedLabourRows` (include-weekends and `weekendCoverage`).
 */
export function computeUnbookedScanWindow(
  referenceDate: Date,
  warningDetection: OrgWarningDetectionSettings,
  invoicing?: OrgInvoicingSettings,
  timeZone: string = organizationZoneOr(),
  /** Rulebook 1.120.0 §5: the region's bank holidays; they are never unbooked days (`dayKeys`). Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
): WarningCoverageWindow {
  const settings = invoicing ?? DEFAULT_INVOICING
  const days = unbookedScanDays({
    bankHolidayDayKeys: bankHolidayDayKeys ?? [],
    referenceIso: referenceDate.toISOString(),
    timeZone,
    clashLookaheadMode: warningDetection.clashLookaheadMode,
    clashLookaheadDays: warningDetection.clashLookaheadDays,
    paymentRunMode: settings.paymentRunMode,
    ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: settings.paymentRunDateRanges }),
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
    includeWeekends: warningDetection.includeWeekendsForUnbookedLabour,
    weekendCoverage: warningDetection.weekendCoverage ?? null,
  })
  const result: WarningCoverageWindow = {
    start: dateFromDayKey(days.startDayKey, timeZone),
    end: dateFromDayKey(days.endDayKey, timeZone),
    startDayKey: days.startDayKey,
    endDayKey: days.endDayKey,
  }
  if (days.fallbackReason) result.fallbackReason = days.fallbackReason
  return result
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Review of #551 (item 3): the range whose bank holidays a warning scan needs, the same on Warnings and Home — the
 * coverage window and the unbooked scan window (a Full week that starts in last December, an invoicing period, a
 * number of days ahead), and at least the 62 days before `referenceDate`. `useOrgBankHolidays` loads the calendar years
 * of its ends (plus this year and next).
 */
export function warningBankHolidayRange(
  referenceDate: Date,
  warningDetection: OrgWarningDetectionSettings | null | undefined,
  invoicing?: OrgInvoicingSettings | null,
  timeZone: string = organizationZoneOr()
): { start: Date; end: Date } {
  const detection = warningDetection ?? DEFAULT_WARNING_DETECTION
  const settings = invoicing ?? undefined
  const coverage = computeWarningCoverageWindow(referenceDate, detection, settings, timeZone)
  const unbooked = computeUnbookedScanWindow(referenceDate, detection, settings, timeZone)
  const starts = [referenceDate.getTime() - 62 * DAY_MS, coverage.start.getTime(), unbooked.start.getTime()].filter(Number.isFinite)
  const ends = [referenceDate.getTime(), coverage.end.getTime(), unbooked.end.getTime()].filter(Number.isFinite)
  return { start: new Date(Math.min(...starts)), end: new Date(Math.max(...ends)) }
}

/**
 * Day keys clashes are checked on: the rulebook's `clashScanDays`. Full week is Monday–Friday plus a
 * Saturday or Sunday of this week that holds a booking (`bookedDayKeys`).
 */
export function computeClashScanDayKeys(
  referenceDate: Date,
  warningDetection: OrgWarningDetectionSettings,
  invoicing?: OrgInvoicingSettings,
  timeZone: string = organizationZoneOr(),
  bookedDayKeys?: readonly string[]
): Set<string> {
  const settings = invoicing ?? DEFAULT_INVOICING
  const days = clashScanDays({
    referenceIso: referenceDate.toISOString(),
    timeZone,
    clashLookaheadMode: warningDetection.clashLookaheadMode,
    clashLookaheadDays: warningDetection.clashLookaheadDays,
    paymentRunMode: settings.paymentRunMode,
    ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: settings.paymentRunDateRanges }),
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
    bookedDayKeys: bookedDayKeys ?? null,
  })
  return new Set(days.dayKeys)
}

/** Notice copy when the saved number of days could not be used: the rulebook's `warningLookaheadFallbackNotice`. */
export { warningLookaheadFallbackNotice } from '@/lib/canonical'

export function computeWarningLookaheadEnd(
  referenceDate: Date,
  warningDetection: OrgWarningDetectionSettings,
  invoicing?: OrgInvoicingSettings,
  timeZone: string = organizationZoneOr()
): Date {
  return computeWarningCoverageWindow(referenceDate, warningDetection, invoicing, timeZone).end
}

function formatScanDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
  }).format(date)
}

/** Copy for the days-ahead stepper — N includes today (iOS numberOfDays). */
export function formatNumberOfDaysScanSummary(
  days: number,
  referenceDate = new Date(),
  timeZone: string = organizationZoneOr()
): string {
  const n = Math.max(1, Math.min(Math.round(days) || 1, 365))
  const window = computeWarningCoverageWindow(referenceDate, {
    detectClashes: true,
    clashLookaheadMode: 'numberOfDays',
    clashLookaheadDays: n,
    includeWeekendsForUnbookedLabour: false,
    excludedUserIdsFromUnbookedWarnings: [],
  }, undefined, timeZone)
  const start = formatScanDay(window.start, timeZone)
  const end = formatScanDay(window.end, timeZone)
  if (n === 1) return `Scans today only (${start}). Today counts as 1 day.`
  if (n === 2) {
    return `Scans today and tomorrow (${start}–${end}). The day you are on is included.`
  }
  return `Scans ${n} calendar days including today: ${start} through ${end}.`
}

export function isDateWithinWarningWindow(
  date: Date,
  windowStart: Date,
  windowEnd: Date,
  timeZone: string = organizationZoneOr()
): boolean {
  const key = dayKey(date, timeZone)
  return key >= dayKey(windowStart, timeZone) && key <= dayKey(windowEnd, timeZone)
}

/** Iterate each calendar day in an inclusive window in the org zone. */
export function eachLondonDay(start: Date, end: Date, timeZone: string = organizationZoneOr()): Date[] {
  const days: Date[] = []
  let cursor = londonMidnight(start, timeZone)
  const lastKey = dayKey(end, timeZone)
  while (dayKey(cursor, timeZone) <= lastKey) {
    days.push(cursor)
    cursor = addLondonDays(cursor, 1, timeZone)
    if (days.length > 400) break
  }
  return days
}
