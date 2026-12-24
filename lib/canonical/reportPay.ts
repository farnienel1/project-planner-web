/**
 * Pay cells on the weekly report and its exports. A PAYE person stays on the
 * report with every booking and hour, but their pay is never shown and never
 * added to a pay total: the cell reads PAYE instead of £0. Self-employed lines
 * show their pay and count toward the totals. Web and iOS both call these;
 * neither decides in a screen or export whether a pay figure is shown.
 *
 * Whether a person is PAYE on a day is `employmentTypeOnDay` (userProfile.ts).
 */

import { timesheetLateExtraRows } from './timesheetLateExtras'
import { timesheetLineIsEmptyStandardPart, type TimesheetLineOrderInput } from './timesheetLineDisplay'
import { normalizeEmploymentType } from './userProfile'
import { canViewPersonPay } from './payProfile'
import { permissionLevelOf } from './permissionLevels'
import { zoneOrLondon } from './dayKeys'
import { documentDayKey } from './peopleDocuments'
import { roundPennies } from './payRate'
import { normalizeDocumentId } from './scheduleSources'
import { parseTimesheetStatusFields } from './timesheetPeriod'
import { payrollLineReview, timesheetEntryDecision, timesheetEntryDeclinedWaiting, timesheetEntryEffectiveAmount, timesheetTrustedFingerprint, type PayrollLineReview } from './timesheetEntryReviews'

/** Text in a PAYE person's pay cell, on screen and in every export. */
export const PAYE_PAY_CELL_LABEL = 'PAYE'

export type ReportPayLineInput = {
  /** True when `employmentTypeOnDay` is `paye` for the day(s) on this line. */
  isPaye?: boolean | null
  /** Stored employment type, used only when `isPaye` is not given. */
  employmentType?: string | null
  pay?: number | null
}

export type ReportPayCell = {
  /** The figure to show, or null when the cell shows `label` (or nothing). */
  pay: number | null
  /** `PAYE` for a PAYE line; null otherwise. */
  label: string | null
  countsTowardPayTotal: boolean
}


function lineIsPaye(line: ReportPayLineInput): boolean {
  if (line.isPaye === true) return true
  if (line.isPaye === false) return false
  if (line.employmentType == null || String(line.employmentType).trim() === '') return false
  return normalizeEmploymentType(line.employmentType) === 'paye'
}

/** One pay line. PAYE shows the label and no figure; a missing or non-finite pay shows nothing. */
export function reportPayCell(line: ReportPayLineInput): ReportPayCell {
  if (lineIsPaye(line)) return { pay: null, label: PAYE_PAY_CELL_LABEL, countsTowardPayTotal: false }
  const pay = typeof line.pay === 'number' && Number.isFinite(line.pay) ? roundPennies(line.pay) : null
  return { pay, label: null, countsTowardPayTotal: pay != null }
}

/** Sum of the lines that count toward pay, in pence-rounded pounds. PAYE lines add nothing. */
export function reportPayTotal(lines: ReadonlyArray<ReportPayLineInput>): number {
  let total = 0
  for (const line of lines) {
    const cell = reportPayCell(line)
    if (cell.countsTowardPayTotal && cell.pay != null) total += cell.pay
  }
  return roundPennies(total)
}

/**
 * A person's total row. When every line is PAYE the total reads PAYE too.
 * A person who changed type inside the period totals only the self-employed lines.
 */
export function reportPersonPayCell(lines: ReadonlyArray<ReportPayLineInput>): ReportPayCell {
  if (lines.length > 0 && lines.every(lineIsPaye)) {
    return { pay: null, label: PAYE_PAY_CELL_LABEL, countsTowardPayTotal: false }
  }
  return { pay: reportPayTotal(lines), label: null, countsTowardPayTotal: true }
}

export type InvoiceLineInput = ReportPayLineInput & {
  /** iOS payroll line name for a PAYE day. */
  isPayeDay?: boolean | null
  /** An annual-leave information line (`timesheetLeaveLines`). */
  isLeave?: boolean | null
  kind?: string | null
  /** The line's organisation-zone day key; with `timesheetDays` a line on another day is left out (1.11.0). */
  dayKey?: string | null
  /**
   * 1.46.0: the line's booking as it is now (`overtimeBookingFingerprint`), so an Edit hours review made against an
   * older version of the booking is stale (`payrollLineReview`). Missing = not checked.
   */
  bookingFingerprint?: string | null
  /** 1.46.0: an overtime line; the booking it comes from; whether that booking has its own overtime line now. */
  isOvertimeLine?: boolean | null
  bookingId?: string | null
  /** The booking's collection (`bookings`, `managerSiteBookings`), so two collections sharing an id stay apart. */
  bookingCollection?: string | null
  bookingHasOvertimeLine?: boolean | null
}

/**
 * Rulebook 1.46.0: the key of the booking a payroll line comes from — its collection (the line's `bookingCollection`, else
 * `managerSiteBookings` for a `mgr-` id and `bookings` otherwise) and `bookingId`, else the line id without its
 * `-normal` / `-ot` suffix; ids without case.
 */
export function payrollLineBookingKey(line: { id?: unknown; bookingId?: unknown; bookingCollection?: unknown } | null | undefined): string {
  if (!line) return ''
  const id = line.bookingId ? String(line.bookingId) : String(line.id ?? '').replace(/-(?:normal|ot)$/i, '')
  // A line without its collection is a labour booking (`bookings`) unless its id says manager site (`mgr-`), so a pair
  // where only one line carries the collection still groups together (fourth review of #324).
  const stored = typeof line.bookingCollection === 'string' ? line.bookingCollection.trim() : ''
  const collection = stored || (/^mgr-/i.test(id) || /^mgr-/i.test(String(line.id ?? '')) ? 'managerSiteBookings' : 'bookings')
  return `${collection}|${normalizeDocumentId(id)}`
}

/**
 * Whether a timesheet line goes on a generated invoice. A PAYE day (rate 0, `isPaye` / `isPayeDay`, or a PAYE
 * `employmentType`) and an annual-leave information line (`isLeave`, or `kind` `leave`) never do — on the live
 * invoice and on the signed-sheet (`weeklyReportOverride`) invoice alike. They stay on the timesheet itself.
 */
export function isInvoiceLine(line: InvoiceLineInput | null | undefined): boolean {
  if (!line) return false
  if (line.isPayeDay === true || lineIsPaye(line)) return false
  if (line.isLeave === true || String(line.kind || '').trim().toLowerCase() === 'leave') return false
  return true
}

/** The lines of a generated invoice, in input order (`isInvoiceLine`). */
export function invoiceLines<T extends InvoiceLineInput>(lines: ReadonlyArray<T> | null | undefined): T[] {
  return (lines || []).filter((line) => isInvoiceLine(line))
}

// MARK: - The rows of a generated timesheet invoice (1.10.0, H1)

const INVOICE_AMOUNT_EPSILON = 0.0001

export type TimesheetInvoiceRowKind = 'labour' | 'priceWork' | 'expense'

/** One invoice row: what is paid and where it came from. The app formats date, job and description. */
export type TimesheetInvoiceRow<L> = {
  kind: TimesheetInvoiceRowKind
  /** The line or entry id as stored. */
  id: string
  amount: number
  /** `override`: the signed snapshot (`weeklyReportOverride`); `live`: the live payroll lines and entries. */
  source: 'override' | 'live'
  /** The live payroll line (labour rows; on an override row when the live line still exists). */
  line: L | null
  /** The stored override row (override rows) or price work / expense entry (live rows). */
  stored: Record<string, unknown> | null
  /**
   * 1.30.1: the row's stored job number, trimmed ('' when none): the override row's, else the live line's for labour;
   * the entry's for price work and expenses. A price work row with none (stored before 1.30.1) is shown as "—"
   * (`priceWorkJobNumberText`); never rewritten.
   */
  jobNumber: string
  /**
   * 1.46.0: the line manager's review applied to a live labour row (`payrollLineReview` against the live line's
   * `bookingFingerprint`), so totals can split an edited row into its standard and overtime parts. Null otherwise.
   */
  review?: PayrollLineReview | null
}

export type TimesheetInvoiceRowsInput<L extends InvoiceLineInput & { id: string; amount: number }> = {
  /** The stored timesheet document (`weeklyReportOverride`, `payrollLineReviews`, `extraEntryReviews`,
   *  `priceWorkEntries`, `expenseEntries`, `managerSignedAt`). */
  sheet: Record<string, unknown> | null | undefined
  /** The live payroll lines the app built for the period (`id`, `amount`, PAYE / leave flags). */
  payrollLines: ReadonlyArray<L> | null | undefined
  /**
   * `decided`: price work and expenses carry their decision (`timesheetEntryDecision`, declined left out) and labour lines
   * their review (`payrollLineReview`, `applyLabourReviews`). `raw`: every entry at its own amount, except one a line
   * manager declined, which pays nothing here too, changed since or not (1.167.0, `timesheetEntryDeclinedWaiting`); on an
   * exported sheet every entry, as it was exported, but one stored as waiting (0).
   */
  extrasMode: 'raw' | 'decided'
  /** Every entry at its own amount, declined ones too: what was submitted (`timesheetTotalsShown`). With `raw` only. */
  asSubmitted?: boolean | null
  /**
   * The days that count on this person's sheet (`timesheetDaysForPerson`, 1.11.0). When given, a labour line whose
   * `dayKey` is not one of them, and a price work or expense entry dated (`date` / `startDate`, organisation zone)
   * on another day, are left out — a PAYE day never produces an invoice row. An empty list leaves no rows.
   */
  timesheetDays?: ReadonlyArray<string> | null
  /** The organisation zone for entry dates (with `timesheetDays`). */
  timeZone?: string | null
  /**
   * 1.22.0: whether the line manager's labour reviews (`payrollLineReview`) apply to live lines in `decided` mode.
   * Missing or null = yes (1.167.0: every reader of a sheet that is not exported gives the figure its signed copy will
   * hold), except on an exported sheet no line manager signed, which stays as it was exported.
   */
  applyLabourReviews?: boolean | null
  /**
   * 1.45.0 (review #322): when `sheet` is the app's loaded copy rather than the stored document, the fingerprints the
   * reader computed for it (`timesheetEntryFingerprintMap` of `parseTimesheetEntries` entries). Without it each entry
   * row is fingerprinted as stored. A `reviewFingerprint` on a row is never read.
   */
  entryFingerprints?: Record<string, string> | null
  /**
   * Rulebook 1.74.0 §8 (owner answer 23 Nov, choice 6): leave off a live labour row that pays nothing (after its review)
   * and is the 0h standard line of a booking with an overtime line on the sheet (`timesheetLineIsEmptyStandardPart`
   * over every payroll line, whatever that overtime line's decision) — the printed invoice, so no lone £0 row. Missing
   * = kept, as before (totals and counts). Amounts and totals never change (the row is £0). A signed snapshot never
   * holds a £0 row anyway.
   */
  omitEmptyStandardParts?: boolean | null
}

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object') : []
}

function jobNumberOf(...values: unknown[]): string {
  for (const value of values) {
    const job = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value.trim() : ''
    if (job) return job
  }
  return ''
}

function amountOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * The rows of a generated invoice for one timesheet, on every platform (rulebook §8):
 *   1. A signed sheet's snapshot (`weeklyReportOverride` `{ lines, priceWork, expenses }`) wins: its rows at their
 *      signed amounts, declined rows and rows of 0 left out, and a labour row whose live line is a PAYE day or a
 *      leave line (`isInvoiceLine`) left out.
 *   2. Otherwise the live lines: labour `invoiceLines(payrollLines)` (PAYE days and leave never), with the line
 *      manager's review (`payrollLineReview`: declined left out, edited at the revised amount) in `decided` mode;
 *      then price work and expenses — in `decided` mode by `timesheetEntryDecision` (declined left out, edited at the
 *      revised amount), in `raw` mode at their own amounts, declined ones left out (1.167.0). An exported sheet no line
 *      manager signed keeps its reviewed labour lines and, in `raw` mode, its declined entries, as before 1.167.0.
 * 1.11.0: with `timesheetDays`, rows on a day the person was PAYE are left out (the PAYE-extras path is removed;
 * owner decisions round 3). Ids compare without case.
 */
export function timesheetInvoiceRows<L extends InvoiceLineInput & { id: string; amount: number }>(
  input: TimesheetInvoiceRowsInput<L>
): TimesheetInvoiceRow<L>[] {
  const sheet = input.sheet && typeof input.sheet === 'object' ? input.sheet : {}
  const lines = input.payrollLines || []
  const liveById = new Map(lines.map((line) => [normalizeDocumentId(line.id), line]))
  const override = (sheet as Record<string, unknown>).weeklyReportOverride
  const rows: TimesheetInvoiceRow<L>[] = []
  const days = input.timesheetDays ? new Set(input.timesheetDays.map((day) => String(day).trim())) : null
  const zone = zoneOrLondon(input.timeZone)
  const onCountedDay = (dayKey: string | null | undefined): boolean => !days || !dayKey || days.has(dayKey)
  const entryDay = (entry: Record<string, unknown>): string | null => documentDayKey(entry.date, zone) ?? documentDayKey(entry.startDate, zone)

  if (override && typeof override === 'object') {
    const snapshot = override as Record<string, unknown>
    for (const row of rowsOf(snapshot.lines)) {
      // 1.46.0: an edited snapshot row stored before 1.46.0 may hold an unrounded revised amount; it counts in pennies
      // (rounding only — a signed line is never re-priced).
      const stored = amountOf(row.amount)
      const amount = row.decision === 'edited' ? roundPennies(stored) : stored
      if (row.decision === 'declined' || amount <= INVOICE_AMOUNT_EPSILON) continue
      const id = String(row.id ?? '').trim()
      const live = liveById.get(normalizeDocumentId(id)) ?? null
      // 1.46.0 (fifth review): the signed copy is final — a row is left out only by its own stored data (a PAYE or
      // leave flag on the signed row), never by the live line or today's employment, so a later back-dated change to
      // PAYE never removes a signed row from the invoice or the totals.
      if (!isInvoiceLine(row as InvoiceLineInput)) continue
      rows.push({ kind: 'labour', id, amount, source: 'override', line: live, stored: row, jobNumber: jobNumberOf(live && (live as unknown as Record<string, unknown>).jobNumber, row.jobNumber) })
    }
    for (const [kind, key] of [['priceWork', 'priceWork'], ['expense', 'expenses']] as const) {
      for (const row of rowsOf(snapshot[key])) {
        const amount = amountOf(row.amount)
        if (row.decision === 'declined' || amount <= INVOICE_AMOUNT_EPSILON) continue
        rows.push({ kind, id: String(row.id ?? '').trim(), amount, source: 'override', line: null, stored: row, jobNumber: jobNumberOf(row.jobNumber) })
      }
    }
    return rows
  }
  if (days && days.size === 0) return rows

  const decided = input.extrasMode === 'decided'
  // 1.167.0: an exported sheet with no signed copy keeps the figures it was exported with, in every reader.
  const { managerSignedAtMs, exportedAtMs } = parseTimesheetStatusFields(sheet)
  const exported = exportedAtMs != null
  const labourReviews = input.applyLabourReviews ?? (managerSignedAtMs != null || !exported)
  // 1.46.0 (review): which bookings have their own overtime line now (by `bookingId`, else the id without its
  // `-normal` / `-ot` suffix), unless the line says so itself.
  const groupOf = (line: L) => payrollLineBookingKey(line)
  const groupsWithOvertime = new Set(lines.filter((line) => line && line.isOvertimeLine === true).map(groupOf))
  for (const line of invoiceLines(lines)) {
    if (!onCountedDay(line.dayKey)) continue
    let amount = line.amount
    let applied: PayrollLineReview | null = null
    if (decided && labourReviews) {
      // 1.46.0: a review made against a booking that has changed since is stale (null): the line at its live amount.
      const review = payrollLineReview(sheet, line.id, {
        bookingFingerprint: line.bookingFingerprint,
        isOvertimeLine: line.isOvertimeLine,
        bookingHasOvertimeLine: line.bookingHasOvertimeLine ?? groupsWithOvertime.has(groupOf(line)),
      })
      if (review?.decision === 'declined') continue
      // 1.46.0: the revised amount in pennies (`roundPennies`), so the invoice rows add up to the invoice total.
      if (review?.decision === 'edited' && review.revisedAmount != null) {
        amount = roundPennies(review.revisedAmount)
        applied = review
      }
    }
    if (
      input.omitEmptyStandardParts === true &&
      Math.abs(amount) <= INVOICE_AMOUNT_EPSILON &&
      timesheetLineIsEmptyStandardPart({ ...(line as TimesheetLineOrderInput), id: line.id, amount }, lines as ReadonlyArray<TimesheetLineOrderInput>)
    ) {
      continue
    }
    rows.push({ kind: 'labour', id: line.id, amount, source: 'live', line, stored: null, jobNumber: jobNumberOf((line as unknown as Record<string, unknown>).jobNumber), review: applied })
  }
  for (const [kind, key] of [['priceWork', 'priceWorkEntries'], ['expense', 'expenseEntries']] as const) {
    for (const entry of rowsOf((sheet as Record<string, unknown>)[key])) {
      if (!onCountedDay(entryDay(entry))) continue
      const own = amountOf(entry.amount)
      let amount = own
      if (decided || (input.asSubmitted !== true && (!exported || timesheetEntryDeclinedWaiting(entry)))) {
        const decision = timesheetEntryDecision(sheet, entry, kind, timesheetTrustedFingerprint(input.entryFingerprints, entry.id))
        if (decision.decision === 'declined' || timesheetEntryDeclinedWaiting({ managerDecision: decision.decision, managerRevisedAmount: decision.revisedAmount })) continue
        if (decided) amount = timesheetEntryEffectiveAmount(decision.decision, decision.revisedAmount, own)
      }
      rows.push({ kind, id: String(entry.id ?? '').trim(), amount, source: 'live', line: null, stored: entry, jobNumber: jobNumberOf(entry.jobNumber) })
    }
  }
  // 1.54.0 §8: late extras (added after the line manager signed) pay only once a reviewer approved them
  // (`timesheetLateExtraDecision`), in either mode — never at their own amount, never by an inline decision. A signed
  // snapshot already holds the approved ones (rows marked `lateExtra`, above).
  for (const late of timesheetLateExtraRows(sheet, { entryFingerprints: input.entryFingerprints })) {
    if (late.decision.state !== 'approved' || late.decision.paid <= INVOICE_AMOUNT_EPSILON) continue
    if (!onCountedDay(entryDay(late.row))) continue
    rows.push({ kind: late.kind, id: late.id, amount: late.decision.paid, source: 'live', line: null, stored: late.row, jobNumber: jobNumberOf(late.row.jobNumber) })
  }
  return rows
}

// MARK: - 1.32.0: pay on the weekly report follows `canViewPersonPay` (owner decisions 5 Nov, §7, §8)

/** The rate and pay cells of a person whose pay the viewer may not see (hours stay). */
export const PAY_HIDDEN_CELL_LABEL = '—'
/** The note under the pay summary when some people's pay is hidden; the grand total covers the people shown. */
export const PAY_HIDDEN_NOTE = 'Rates and pay are shown only for people whose pay you may see; the grand total covers those people only.'

type ReportPayPersonRow = {
  lines: ReadonlyArray<{ rate: number; pay: number; rateText?: string; payLabel?: string | null; isPaye?: boolean }>
  personTotal: number
  personTotalLabel?: string | null
  paySubject?: Record<string, unknown> | null
}

/**
 * The weekly report pay summary for one viewer (rulebook §7, §8, 1.32.0): each person's rate and pay are shown only when
 * `canViewPersonPay(viewer, person, roster)` (default context — the weekly report is not a timesheet review): admins
 * every person; a manager with the Operatives toggle operatives; everyone the person themself. Anyone else sees the
 * hours with the rate and pay cells `PAY_HIDDEN_CELL_LABEL`. The grand total is `reportPayTotal` over the visible rows
 * only, so a hidden figure never leaks through a total; `hiddenPeople` counts the rows hidden (show `PAY_HIDDEN_NOTE`).
 * A row with no known person (`paySubject` missing) is visible to admins only.
 */
export function reportPayForViewer<T extends ReportPayPersonRow>(
  rows: ReadonlyArray<T>,
  input: { viewer: Record<string, unknown> | null | undefined; roster?: ReadonlyArray<Record<string, unknown>> | null }
): { rows: T[]; grandTotal: number; hiddenPeople: number } {
  const viewer = input.viewer ?? null
  const viewerIsAdmin = Boolean(viewer) && viewer?.isActive !== false && (viewer?.isPlatformOwner === true || permissionLevelOf(viewer) === 'admin')
  const canView = (subject: Record<string, unknown>) => canViewPersonPay(viewer as never, subject as never, (input.roster || []) as never)
  let hiddenPeople = 0
  const out: T[] = []
  const visibleLines: ReportPayLineInput[] = []
  for (const row of rows || []) {
    const visible = row.paySubject ? viewerIsAdmin || canView(row.paySubject) : viewerIsAdmin
    if (visible) {
      out.push(row)
      for (const line of row.lines) visibleLines.push({ isPaye: line.isPaye === true, pay: line.pay })
      continue
    }
    hiddenPeople += 1
    out.push({
      ...row,
      lines: row.lines.map((line) => ({ ...line, rate: 0, pay: 0, rateText: PAY_HIDDEN_CELL_LABEL, payLabel: PAY_HIDDEN_CELL_LABEL })),
      personTotal: 0,
      personTotalLabel: PAY_HIDDEN_CELL_LABEL,
    })
  }
  return { rows: out, grandTotal: reportPayTotal(visibleLines), hiddenPeople }
}
