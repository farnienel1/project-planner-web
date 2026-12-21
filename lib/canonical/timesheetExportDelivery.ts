/**
 * Rulebook 1.134.0 (§8, web/iPhone alignment group 3, owner decisions 20 Dec rows 10, 11, 15).
 *
 * - `paymentRunPeriodText`: a pay run's dates as notices and emails print them, "1 – 15 December 2026", from
 *   organisation-zone day keys (never the phone's zone or locale). Moved unchanged from web `formatPaymentPeriodLine`.
 * - `timesheetExportEmailBatches`: Export sends ONE email per pay run (the iPhone's way), oldest run first.
 * - `timesheetExportPayWait`: while anyone's pay details are still loading, Export exports nobody
 *   (`TIMESHEET_EXPORT_PAY_LOADING_MESSAGE`, the iPhone's words).
 */
import { calendarDayOfDayKey, englishDayKeyText, ENGLISH_MONTH_NAMES } from './englishText'

/**
 * "1 – 15 December 2026" (same month), "16 November – 15 December 2026" (same year), "16 December 2026 –
 * 15 January 2027" (across years). '' when either key is
 * not "YYYY-MM-DD". Day keys are the organisation's days (`dayKeyInZone`).
 */
export function paymentRunPeriodText(startDayKey: string, endDayKey: string): string {
  const start = calendarDayOfDayKey(startDayKey)
  const end = calendarDayOfDayKey(endDayKey)
  if (!start || !end) return ''
  if (start.y === end.y && start.m === end.m) return `${start.d} – ${end.d} ${ENGLISH_MONTH_NAMES[end.m - 1]} ${end.y}`
  if (start.y === end.y) return `${start.d} ${ENGLISH_MONTH_NAMES[start.m - 1]} – ${end.d} ${ENGLISH_MONTH_NAMES[end.m - 1]} ${end.y}`
  return `${englishDayKeyText(startDayKey, 'dayMonthYear')} – ${englishDayKeyText(endDayKey, 'dayMonthYear')}`
}

export type TimesheetExportEmailSheet = { startDayKey: string; endDayKey: string }

export type TimesheetExportEmailBatch = {
  startDayKey: string
  endDayKey: string
  /** `paymentRunPeriodText` of the run: the email's title line. */
  periodText: string
  /** Positions in the input of the sheets this email carries, in input order. */
  indexes: number[]
}

/**
 * One email per pay run: the exported sheets grouped by their run (start and end day keys), oldest run first, each
 * batch holding the positions of its sheets in input order. Sheets with an unreadable day key are left out.
 */
export function timesheetExportEmailBatches(sheets: ReadonlyArray<TimesheetExportEmailSheet>): TimesheetExportEmailBatch[] {
  const batches = new Map<string, TimesheetExportEmailBatch>()
  ;(sheets ?? []).forEach((sheet, index) => {
    const startDayKey = String(sheet?.startDayKey ?? '').trim()
    const endDayKey = String(sheet?.endDayKey ?? '').trim()
    const periodText = paymentRunPeriodText(startDayKey, endDayKey)
    if (!periodText) return
    const key = `${startDayKey}|${endDayKey}`
    const batch = batches.get(key) ?? { startDayKey, endDayKey, periodText, indexes: [] }
    batch.indexes.push(index)
    batches.set(key, batch)
  })
  return Array.from(batches.values()).sort((a, b) =>
    a.startDayKey === b.startDayKey ? a.endDayKey.localeCompare(b.endDayKey) : a.startDayKey.localeCompare(b.startDayKey)
  )
}

/** The iPhone's words while one person's pay record or rate history is still loading (`PrivatePayOverlayReadiness`). */
export const TIMESHEET_EXPORT_PAY_LOADING_MESSAGE = 'Loading pay details…'

export type TimesheetExportPayStatus = 'ready' | 'loading' | 'failed'

/**
 * Whether Export must wait: true when any listed person's pay details are still loading — then nobody is exported and
 * the screen shows `TIMESHEET_EXPORT_PAY_LOADING_MESSAGE`. A person whose pay could not be read (`failed`) does not
 * hold the others; each app names and skips them as before.
 */
export function timesheetExportPayWait(statuses: ReadonlyArray<TimesheetExportPayStatus | string>): {
  wait: boolean
  message: string | null
} {
  const wait = (statuses ?? []).some((status) => status === 'loading')
  return { wait, message: wait ? TIMESHEET_EXPORT_PAY_LOADING_MESSAGE : null }
}
