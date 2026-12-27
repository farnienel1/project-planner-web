/**
 * Rulebook 1.142.0 §8 (Android P235): the timesheet PDF as rows and words, so each app only draws it. Moved unchanged from
 * web (`lib/timesheets/timesheetExport.ts`, `invoicePdf.ts`, `invoiceGenerator.ts`, `timesheetRevisionCopy.ts`).
 *
 * Which rows count and what each pays is `timesheetInvoiceRows` (the signed copy first); nothing is priced here. Fonts,
 * positions, wrapping, page breaks and "(cont.)" rows are the app's drawing. The pages of evidence after it are
 * `timesheetEvidencePages`.
 */
import { dayKeyInZone } from '../orgTime/zoneTime'
import { englishDayKeyText, englishInstantStampText } from './englishText'
import { formatMoney } from './money'
import { weekdayPaidHours, type OrgPayrollTimePolicy } from './organizationSettings'
import { roundPennies } from './payRate'
import { payrollDayRateHours, timesheetLineClockText } from './payrollHours'
import { payrollTimePolicyForDayFromState, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { documentDayKey, documentInstantMs } from './peopleDocuments'
import type { PersonIdsInput } from './personIds'
import { priceWorkJobNumberText } from './priceWorkJobNumber'
import { timesheetInvoiceRows } from './reportPay'
import { TIMESHEET_DOCUMENT_NUMBER_LABEL, TIMESHEET_DOCUMENT_TITLE, TIMESHEET_DOCUMENT_TOTAL_LABEL } from './timesheetClarity'
import { paymentRunPeriodText } from './timesheetExportDelivery'
import { timesheetLineDisplay, timesheetLineDisplayOrder } from './timesheetLineDisplay'
import { TIMESHEET_RATE_NOT_SET_TEXT, isClockSpanLabel, signedTimesheetLineWords, timesheetLabourDetails, timesheetLineSumAddsUp, type SignedTimesheetLineInput, type TimesheetPayLineInput } from './timesheetPayLineText'
import { personRateHistoryIds } from './timesheetPayrollLines'
import {
  TIMESHEET_REVISION_DIFFERENCE_UNKNOWN,
  parseTimesheetRevisionDocId,
  timesheetExportedTotal,
  timesheetInvoiceNumber,
  timesheetInvoiceNumberForRevision,
  timesheetRevisionDifference,
  timesheetRevisionLabel,
  type TimesheetVersion,
} from './timesheetRevisions'

/** A live labour line as the document reads it: `timesheetPayrollLines(...).lines`. */
export type TimesheetDocumentPayrollLine = TimesheetPayLineInput & {
  id: string
  dateMs: number
  dayKey?: string
  jobNumber: string
  projectName: string
  bookingId?: string
  bookingCollection?: string
  bookingStartTime?: string
  bookingEndTime?: string
  bookingFingerprint?: string
  bookingHasOvertimeLine?: boolean
}

export type TimesheetDocumentLine = {
  /** "Wed 16 Sept". */
  date: string
  /** "—" when there is none. */
  jobNumber: string
  /** The job's name or the place; "Price work" or "Expense". */
  projectName: string
  details: string
  description: string
  amount: number
  /** The `timesheetInvoiceRows` row this line came from (kind and stored id), for the evidence pages (1.45.0). */
  kind?: 'labour' | 'priceWork' | 'expense'
  entryId?: string
}

type SignedLine = SignedTimesheetLineInput & { jobNumber?: string; projectName?: string; date?: unknown }

/** "Wed 16 Sept" of a stored instant in the organisation's zone; '' when there is none. */
function dayText(value: unknown, timeZone: string): string {
  return englishDayKeyText(documentDayKey(value, timeZone) ?? '', 'shortWeekdayDayShortMonth')
}

/** A price work or expense row's details: its title, then its description when it has another one. Never a rate. */
export function timesheetExtraDetails(title: string, details = ''): string {
  const name = title.trim()
  const more = details.trim()
  return more && more !== name ? `${name} · ${more}` : name
}

export type TimesheetDocumentLinesInput = {
  /** The stored sheet: `weeklyReportOverride`, reviews, price work, expenses, late extras, `managerSignedAt`. */
  sheet: Record<string, unknown> | null | undefined
  /** The live labour lines (`timesheetPayrollLines`); none for a sheet drawn from its signed copy alone. */
  lines: ReadonlyArray<TimesheetDocumentPayrollLine>
  /** The organisation's zone. */
  timeZone: string
  /** `decided` for an export, a revision or once the line manager has signed; `raw` for the person's own before that. */
  extrasMode: 'raw' | 'decided'
  /** Organisation currency (`formatMoney`). */
  currency?: string | null
  /** The organisation's working hours state: a signed line's day units and a Full day line's times read their own day's. */
  policyState?: PayrollTimePolicyState | null
  /** The organisation's paid day when there is no `policyState`. */
  standardDayHours?: number | null
  /** `timesheetDaysForPerson`: rows on another (PAYE) day are left out. */
  timesheetDays?: ReadonlyArray<string> | null
  /** Only when `sheet` is an app's loaded copy (`timesheetEntryFingerprintMap`). */
  entryFingerprints?: Record<string, string> | null
}

/** In-process callers may give the working hours by day themselves (web's loose policy fields) instead of `policyState`. */
export type TimesheetDocumentDayRules = {
  policyOn?: (dayKey: string) => OrgPayrollTimePolicy
  standardDayHoursOn?: (dayKey: string) => number
}

/**
 * The document's rows, in the order printed: labour booking by booking (`timesheetLineDisplayOrder`: each booking's
 * standard row, then its overtime row), then price work, expenses and approved late extras. Declined, £0 signed, PAYE and
 * leave rows are not among them (`timesheetInvoiceRows`), nor the lone £0 standard row of an all-overtime booking. The
 * details show the row's decided amount; a signed line keeps its stored wording and is never re-priced.
 */
export function timesheetDocumentLines(input: TimesheetDocumentLinesInput, dayRules?: TimesheetDocumentDayRules): TimesheetDocumentLine[] {
  const { timeZone, extrasMode } = input
  const currency = input.currency ?? undefined
  const state = input.policyState ?? null
  const policyOn = dayRules?.policyOn ?? (state ? (dayKey: string) => payrollTimePolicyForDayFromState(state, dayKey) : undefined)
  const standardOn = dayRules?.standardDayHoursOn ?? (state ? (dayKey: string) => weekdayPaidHours(payrollTimePolicyForDayFromState(state, dayKey)) : undefined)
  const dayKeyOf = (ms: number) => dayKeyInZone(new Date(ms), timeZone)
  const decided = timesheetInvoiceRows({
    sheet: input.sheet,
    payrollLines: input.lines ?? [],
    extrasMode,
    timesheetDays: input.timesheetDays ?? null,
    timeZone,
    entryFingerprints: input.entryFingerprints ?? null,
    omitEmptyStandardParts: true,
  })
  const labourOrder = timesheetLineDisplayOrder(
    decided
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.kind === 'labour')
      .map(({ row, index }) => {
        const live = row.line
        const stored = row.source === 'override' ? row.stored : null
        return {
          index,
          id: row.id,
          bookingId: live?.bookingId ?? (typeof stored?.bookingId === 'string' && stored.bookingId ? stored.bookingId : undefined),
          bookingCollection: live?.bookingCollection,
          dayKey: live?.dayKey || documentDayKey(live ? live.dateMs : stored?.date, timeZone) || '',
          isOvertimeLine: live ? live.isOvertimeLine === true : stored?.isOvertime === true,
          paidHours: live ? live.paidHours : typeof stored?.paidHours === 'number' ? stored.paidHours : null,
          amount: row.amount,
          bookingStartTime: live?.bookingStartTime ?? null,
          bookingEndTime: live?.bookingEndTime ?? null,
          details: live ? String(live.details ?? '') : String(stored?.details ?? ''),
        }
      }),
    {
      // Only a live row is ever left off: a signed copy never holds a £0 row (`timesheetInvoiceRows`).
      effectiveAmount: (line) => (decided[line.index].source === 'override' ? Number.POSITIVE_INFINITY : line.amount ?? 0),
      day: policyOn,
    }
  )
  const ordered = [...labourOrder.map((line) => decided[line.index]), ...decided.filter((row) => row.kind !== 'labour')]
  return ordered.map((row) => {
    if (row.kind === 'labour') {
      const live = row.line
      const signed = row.source === 'override' ? (row.stored as unknown as SignedLine) : null
      const signedDay = signed ? documentDayKey(signed.date, timeZone) : null
      const priced = live && (row.amount === live.amount ? live : { ...live, amount: row.amount })
      const edited = signed?.decision === 'edited'
      const sameHours = live != null && signed != null && Math.abs(live.paidHours - signed.paidHours) < 0.005
      const asSigned = () => {
        // The paid day an edited line's stored days were counted in: its booking's own, or its day's (`payrollDayRateHours`).
        const rates = edited && signedDay != null && policyOn ? payrollDayRateHours({ policy: policyOn(signedDay), dayKey: signedDay, timeZone }) : null
        const ownDay = edited && sameHours ? live?.standardDayHours : signed?.isOvertime ? rates?.overtimeDayHours : rates?.standardDayHours
        return signedTimesheetLineWords(signed as SignedLine, ownDay ?? (signedDay != null && standardOn ? standardOn(signedDay) : (input.standardDayHours as number)), currency)
      }
      // A signed row reads from its booking while the booking's hours and rate make the signed amount. Otherwise from the
      // signed copy, when that holds the sum, or when its amount was changed and the booking is not what was signed.
      const bookingFits = priced && (!signed || (edited ? sameHours && timesheetLineSumAddsUp(priced) : !signed.payBasis || timesheetLineSumAddsUp(priced)))
      const copy = bookingFits ? null : asSigned()
      const bookingChanged = edited && (!sameHours || (copy?.amountBefore != null && copy.amountBefore !== live?.amount))
      const details = copy && (!priced || copy.addsUp || bookingChanged) ? copy.details : timesheetLabourDetails(priced as TimesheetPayLineInput, currency)
      const jobNumber = row.source === 'override' ? (live?.jobNumber || signed?.jobNumber || '—').trim() || '—' : live?.jobNumber || '—'
      const projectName = live?.projectName || signed?.projectName || ''
      // 1.70.0 (`timesheetLineDisplay`): a live Full day / AM / PM line reads its times on that day.
      let shownDetails = details
      if (live && row.source !== 'override') {
        const storedDetails = String(live.details ?? '')
        const dayKey = dayKeyOf(live.dateMs)
        const { times } = timesheetLineDisplay({ jobNumber: '', projectName, details: storedDetails, dayKey }, policyOn ? policyOn(dayKey) : null)
        if (times !== '' && times !== storedDetails.trim() && !isClockSpanLabel(timesheetLineClockText(storedDetails))) shownDetails = [times, details].filter(Boolean).join(' · ')
      }
      return {
        date: dayText(live ? live.dateMs : signed?.date, timeZone),
        jobNumber,
        projectName,
        details: shownDetails,
        description: [`${row.source === 'override' ? jobNumber : live?.jobNumber} ${projectName}`, shownDetails].filter(Boolean).join(' · '),
        amount: row.amount,
        kind: 'labour',
        entryId: row.id,
      }
    }
    const entry = row.stored ?? {}
    const label = row.kind === 'priceWork' ? 'Price work' : 'Expense'
    const details = timesheetExtraDetails(String(entry.title ?? ''), String(entry.details ?? ''))
    const jobNumber =
      row.kind === 'priceWork' ? priceWorkJobNumberText(row.jobNumber) : row.source === 'live' && extrasMode === 'raw' ? '—' : row.jobNumber || '—'
    return {
      date: dayText(row.source !== 'override' && row.kind === 'priceWork' ? entry.startDate : entry.date, timeZone),
      jobNumber,
      projectName: label,
      details,
      description: `${jobNumber} ${label} · ${details}`,
      amount: row.amount,
      kind: row.kind === 'priceWork' ? 'priceWork' : 'expense',
      entryId: row.id,
    }
  })
}

/** The rows' total, rounded to pennies as `timesheetTotals` rounds the same rows. */
export function timesheetDocumentTotal(lines: ReadonlyArray<Pick<TimesheetDocumentLine, 'amount'>>): number {
  return roundPennies(lines.reduce((sum, line) => sum + line.amount, 0))
}

// MARK: - The notes under the total

/** Who signed the sheet and when, in the organisation's zone: "Operative signed by Ada Booked on 1 Oct 2026, 10:00." */
export function timesheetSignatureNotes(
  sheet: {
    operativeSignedByName?: unknown
    operativeSignedAt?: unknown
    managerSignedByName?: unknown
    managerSignedAt?: unknown
  },
  timeZone: string
): string[] {
  const note = (words: string, name: unknown, at: unknown) => {
    const ms = documentInstantMs(at)
    return name && ms != null ? [`${words} ${name} on ${englishInstantStampText(new Date(ms), timeZone)}.`] : []
  }
  return [
    ...note('Operative signed by', sheet?.operativeSignedByName, sheet?.operativeSignedAt),
    ...note('Line manager counter-signed by', sheet?.managerSignedByName, sheet?.managerSignedAt),
  ]
}

export type TimesheetRateHistoryRow = {
  id: string
  userId?: string | null
  operativeId?: string | null
  /** null: the rate was cleared. */
  dayRate: number | null
  payBasis?: string | null
  effectiveAtMs: number
}

/**
 * The rate changes that took effect inside the pay run, under every id the person's rate history may be filed under
 * (`personRateHistoryIds`): "Rate updated to £250.00/day from Tue 22 Sept.", "Rate cleared from Thu 1 Oct."; a row filed
 * under an `operatives` id reads "Operative rate …", and one filed under both is noted both ways.
 */
export function timesheetRateChangeNotes(input: {
  history: ReadonlyArray<TimesheetRateHistoryRow>
  person: PersonIdsInput & { id: string }
  operatives: ReadonlyArray<{ id: string; email?: string | null }>
  startDayKey: string
  endDayKey: string
  timeZone: string
  currency?: string | null
}): string[] {
  const ids = personRateHistoryIds(input.person, input.operatives)
  const notes = new Set<string>()
  const add = (field: 'userId' | 'operativeId', personIds: ReadonlyArray<string>, words: string) => {
    const keys = new Set(personIds.map((id) => id.toLowerCase()))
    const seen = new Set<string>()
    for (const row of input.history) {
      if (!keys.has(String(row[field] ?? '').trim().toLowerCase()) || !Number.isFinite(row.effectiveAtMs)) continue
      const day = dayKeyInZone(new Date(row.effectiveAtMs), input.timeZone)
      if (day < input.startDayKey || day > input.endDayKey || seen.has(row.id)) continue
      seen.add(row.id)
      const change = row.dayRate == null ? 'cleared' : `updated to ${formatMoney(row.dayRate, input.currency)}${row.payBasis === 'hourly' ? '/hr' : '/day'}`
      notes.add(`${words} ${change} from ${dayText(row.effectiveAtMs, input.timeZone)}.`)
    }
  }
  add('userId', ids.userIds, 'Rate')
  add('operativeId', ids.operativeIds, 'Operative rate')
  return [...notes].sort((a, b) => a.localeCompare(b))
}

// MARK: - A version's REV label, number and difference (1.55.0)

export type TimesheetRevisionCopy = {
  /** 'REV 1', or '' for the original. */
  label: string
  /** From the stored original (its id and stored `userId`), never the viewer's or the current users id. */
  invoiceNumber: string
  /** "+£44.12" from the previous version, `TIMESHEET_REVISION_DIFFERENCE_UNKNOWN`, or null for the original. */
  differenceText: string | null
  /** "REV 1 · +£44.12 from the previous version" for the document, or ''. */
  note: string
}

/** What the document shows for one version: `documentId` its stored id, `chain` the pay run's stored versions. */
export function timesheetRevisionCopy(input: {
  documentId: string | null | undefined
  chain: ReadonlyArray<TimesheetVersion>
  /** This version's total (`timesheetDocumentTotal`). */
  total: number | null | undefined
  currency: string
}): TimesheetRevisionCopy {
  const ref = parseTimesheetRevisionDocId(input.documentId)
  const revision = ref?.revision ?? 0
  const original = input.chain.find((version) => version.revision === 0)
  const invoiceNumber = ref
    ? timesheetInvoiceNumberForRevision(
        timesheetInvoiceNumber({ documentId: ref.baseDocumentId, userId: original?.data.userId ?? input.chain[0]?.data.userId }),
        revision
      )
    : ''
  const label = timesheetRevisionLabel(revision)
  if (revision === 0) return { label, invoiceNumber, differenceText: null, note: '' }
  const previous = input.chain.find((version) => version.revision === revision - 1)
  const previousTotal = previous ? timesheetExportedTotal(previous.data) : null
  const difference = previousTotal == null ? null : timesheetRevisionDifference({ total: input.total, previousTotal, currency: input.currency })
  const differenceText = difference?.text ?? (previous ? TIMESHEET_REVISION_DIFFERENCE_UNKNOWN : null)
  return {
    label,
    invoiceNumber,
    differenceText,
    note: difference ? `${label} · ${difference.text} from the previous version` : differenceText ? `${label} · ${differenceText}` : label,
  }
}

// MARK: - The whole document

export const TIMESHEET_DOCUMENT_BRAND = 'Project Planner'
export const TIMESHEET_DOCUMENT_COLUMNS: ReadonlyArray<string> = Object.freeze(['Date / Project', 'Details', 'Amount'])
/** The period's label on a person's own document, and on an exported one. */
export const TIMESHEET_DOCUMENT_PERIOD_LABEL = 'TIMESHEET PERIOD'
export const TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL = 'PAYMENT RUN'
export const TIMESHEET_DOCUMENT_EMPTY_MESSAGE = 'No work entries were found for this timesheet period.'
/** 1.201.0: "Notes"; the two signature lines stand under it as well, also when no rate changed. */
export const TIMESHEET_DOCUMENT_NOTES_TITLE = 'Notes'
export const TIMESHEET_DOCUMENT_NO_RATE_TEXT = TIMESHEET_RATE_NOT_SET_TEXT

export type TimesheetDocumentMeta = { label: string; value: string }

export type TimesheetDocument = {
  title: string
  brand: string
  /** The rows of two under the title, left and right; null leaves that side empty. */
  metaRows: Array<[TimesheetDocumentMeta | null, TimesheetDocumentMeta | null]>
  columns: ReadonlyArray<string>
  /** `date` over `jobNumber`; `name` over `details`; `amountText` on the right. */
  rows: Array<{ date: string; jobNumber: string; name: string; details: string; amount: number; amountText: string }>
  /** Shown in place of the rows when there are none. */
  emptyMessage: string
  totalLabel: string
  totalText: string
  notesTitle: string
  /** Each its own bullet under `notesTitle`; no title when empty. */
  notes: string[]
}

/**
 * Everything the timesheet PDF prints, in order. Nothing here is priced: `lines` are `timesheetDocumentLines` and
 * `amount` their `timesheetDocumentTotal` (null: "Rate not set").
 */
export function timesheetDocument(input: {
  organizationName: string
  personName: string
  startDayKey: string
  endDayKey: string
  timeZone: string
  generatedAtMs: number
  lines: ReadonlyArray<TimesheetDocumentLine>
  amount: number | null
  currency?: string | null
  /** Rate changes and signatures, in the order printed; a rebuilt old export's note last. */
  notes?: ReadonlyArray<string> | null
  vatNumber?: string | null
  utrNumber?: string | null
  /** `timesheetRevisionCopy`: `invoiceNumber` and `note`. */
  invoiceNumber?: string | null
  revisionNote?: string | null
  title?: string | null
  /** `TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL` on an export; missing `TIMESHEET_DOCUMENT_PERIOD_LABEL`. */
  periodLabel?: string | null
  totalLabel?: string | null
  emptyMessage?: string | null
}): TimesheetDocument {
  const meta = (label: string, value: string | null | undefined): TimesheetDocumentMeta | null => (value ? { label, value } : null)
  const metaRows: TimesheetDocument['metaRows'] = [
    [
      { label: 'Company', value: input.organizationName },
      { label: 'Name', value: input.personName },
    ],
    [
      { label: 'Generated', value: Number.isFinite(input.generatedAtMs) ? englishInstantStampText(new Date(input.generatedAtMs), input.timeZone) : '' },
      { label: input.periodLabel || TIMESHEET_DOCUMENT_PERIOD_LABEL, value: paymentRunPeriodText(input.startDayKey, input.endDayKey) },
    ],
  ]
  for (const pair of [
    [meta(TIMESHEET_DOCUMENT_NUMBER_LABEL, input.invoiceNumber), meta('Revision', input.revisionNote)],
    [meta('VAT number', input.vatNumber), meta('UTR number', input.utrNumber)],
  ] as TimesheetDocument['metaRows']) {
    if (pair[0] || pair[1]) metaRows.push(pair)
  }
  return {
    title: input.title || TIMESHEET_DOCUMENT_TITLE,
    brand: TIMESHEET_DOCUMENT_BRAND,
    metaRows,
    columns: TIMESHEET_DOCUMENT_COLUMNS,
    rows: (input.lines ?? []).map((line) => ({
      date: line.date,
      jobNumber: line.jobNumber || '—',
      name: line.projectName || line.description,
      details: line.details || line.description,
      amount: line.amount,
      amountText: formatMoney(line.amount, input.currency),
    })),
    emptyMessage: input.emptyMessage || TIMESHEET_DOCUMENT_EMPTY_MESSAGE,
    totalLabel: input.totalLabel || TIMESHEET_DOCUMENT_TOTAL_LABEL,
    totalText: input.amount != null ? formatMoney(input.amount, input.currency) : TIMESHEET_DOCUMENT_NO_RATE_TEXT,
    notesTitle: TIMESHEET_DOCUMENT_NOTES_TITLE,
    notes: [...(input.notes ?? [])],
  }
}
