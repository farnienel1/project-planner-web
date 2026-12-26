/**
 * The words on the Overtime, Price work and Expenses pages (rulebook §25, §26; Android P277): the three range buttons,
 * the past payruns, the saved reports and a waiting request, the same on every app. Words that differ between the apps
 * (the words after a report is made on the Overtime page) stay in each app.
 * Days are payrun day text (`formatPayePayrunDay`); a saved report's time is the organisation's, never the device's.
 */

import { zoneOrLondon } from './dayKeys'
import { englishInstantDayText, englishInstantStampText } from './englishText'
import type { PayeClaimKind } from './payeClaims'
import { formatPayePayrunDay } from './payePayrun'

export const PAYE_PAGES_COPY = {
  currentPayrun: 'Current PAYE payrun',
  pastPayruns: 'Past PAYE payruns',
  customRange: 'Custom date range',
  noPastPayruns: 'No past PAYE payruns yet.',
  rangeStart: 'Start',
  rangeEnd: 'End',
  savedOvertimeReports: 'Saved overtime reports',
  savedReportsForRange: 'Saved reports for this range',
  savedReportsFailed: 'Saved reports could not be loaded.',
  /** A report whose server time is not back yet. */
  savedReportSaving: 'saving…',
  /** 1.194.2: under the saved reports while `overtimeReportCheck` answers `checking`; the download waits for it. */
  savedReportChecking: 'Checking for changes…',
  /** 1.194.2: above the saved reports when `overtimeReportCheck` answers `unread`; the report still downloads. */
  savedReportsUnchecked: 'We could not check whether bookings have changed since these reports were made. You can still download them.',
  waitingForApproval: 'Waiting for approval',
} as const

/** The custom range's button, by the page it is on: "View Overtime", "View Price work", "View Expenses" (point 148). */
export function payeRangeButtonLabel(page: 'overtime' | PayeClaimKind): string {
  if (page === 'priceWork') return 'View Price work'
  return page === 'expense' ? 'View Expenses' : 'View Overtime'
}

/** "26 Oct – 25 Nov": a payrun or range on these pages. */
export function payeRangeText(range: { start: string; end: string }): string {
  return `${formatPayePayrunDay(range.start)} – ${formatPayePayrunDay(range.end)}`
}

/** A past payrun's second line: "Paid 25 Nov". */
export function payePayrunPaidText(payDate: string): string {
  return `Paid ${formatPayePayrunDay(payDate)}`
}

/** "Overtime request · 26 Oct – 25 Nov". */
export function overtimeRequestTitle(range: { start: string; end: string }): string {
  return `Overtime request · ${payeRangeText(range)}`
}

/**
 * When a saved report was made, in the organisation zone: "24 Nov 2026, 14:05", or with `dayOnly` "24 Nov 2026"; ''
 * while its server time is not back.
 */
export function savedReportTimeText(input: { generatedAtMs?: number | null; timeZone?: string | null; dayOnly?: boolean }): string {
  const ms = Number(input.generatedAtMs ?? 0)
  if (!ms || Number.isNaN(new Date(ms).getTime())) return ''
  const zone = zoneOrLondon(input.timeZone)
  return input.dayOnly ? englishInstantDayText(new Date(ms), zone, 'dayShortMonthYear') : englishInstantStampText(new Date(ms), zone)
}
