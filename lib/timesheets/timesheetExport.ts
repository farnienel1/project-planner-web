/**
 * iOS parity: InvoicingView.TimesheetExportHelper / ResendEmailService.sendTimesheetExportEmail.
 *
 * Rulebook 1.142.0 (P235): the document's rows, notes and file names are the rulebook's (`lib/canonical/timesheetDocument.ts`,
 * `lib/canonical/timesheetExport.ts`); this file only turns web's dates and loaded draft into their input.
 */
import {
  timesheetDocumentLines,
  timesheetDocumentTotal,
  timesheetRateChangeNotes,
  timesheetSignatureNotes,
  type TimesheetDocumentLine,
  type TimesheetRateHistoryRow,
} from '@/lib/canonical/timesheetDocument'
import { timesheetPaymentRunStamp } from '@/lib/canonical/timesheetExport'
import { draftEntryFingerprints, timesheetSheetFields } from '@/lib/timesheets/timesheetAdjustments'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import type { TimesheetPayrollSummary } from '@/lib/timesheets/timesheetPayrollCollector'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { dayKey } from '@/lib/ios-parity/londonTime'
import type { Operative, User } from '@/types'
import type { OperativeDayRateHistoryCollection, OperativeDayRateHistoryEntry } from '@/lib/timesheets/dayRateHistoryStorage'
import type { OrgPayrollTimePolicy } from '@/lib/canonical/organizationSettings'
import { emailDocument, emailHeading, emailLink, emailList, emailStrong, emailText } from '@/lib/email/emailTheme'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export { timesheetExportFileName } from '@/lib/canonical/timesheetExport'
export { timesheetExtraDetails as extraInvoiceDetails } from '@/lib/canonical/timesheetDocument'

export type TimesheetInvoiceLine = TimesheetDocumentLine

/** "16.09.26 30.09.26" (`timesheetPaymentRunStamp`). */
export function paymentRunDateStamp(start: Date, end: Date, timeZone: string): string {
  return timesheetPaymentRunStamp(dayKey(start, timeZone), dayKey(end, timeZone))
}

export function signatureNotes(draft: TimesheetDraft, timeZone: string = organizationZoneOr()): string[] {
  return timesheetSignatureNotes(draft, timeZone)
}

/** iOS InvoicePDFGenerationSupport.rateChangeNotes; the rulebook's `timesheetRateChangeNotes`. */
export function invoiceRateChangeNotes({
  history,
  user,
  operatives,
  periodStart,
  periodEnd,
  timeZone,
  currencyCode,
}: {
  history: OperativeDayRateHistoryCollection
  user: User
  operatives: Operative[]
  periodStart: Date
  periodEnd: Date
  timeZone: string
  /** Organisation currency (`formatMoney`). */
  currencyCode?: string
}): string[] {
  // Each index lists a row under one of its ids; the rulebook notes a row once per kind of id.
  const rows = (byId: Record<string, OperativeDayRateHistoryEntry[]>, field: 'userId' | 'operativeId'): TimesheetRateHistoryRow[] =>
    Object.entries(byId).flatMap(([id, entries]) =>
      entries.map((entry) => ({ id: entry.id, [field]: id, dayRate: entry.dayRate, payBasis: entry.payBasis, effectiveAtMs: entry.effectiveAt.getTime() }))
    )
  return timesheetRateChangeNotes({
    history: [...rows(history.byUserId, 'userId'), ...rows(history.byOperativeId, 'operativeId')],
    person: user,
    operatives,
    startDayKey: dayKey(periodStart, timeZone),
    endDayKey: dayKey(periodEnd, timeZone),
    timeZone,
    currency: currencyCode,
  })
}

/** The document's rows (`timesheetDocumentLines`) of web's loaded draft and live lines. */
export function invoiceLinesForTimesheet({
  payroll,
  draft,
  timeZone,
  extrasMode,
  standardDayHours,
  standardDayHoursOn,
  dayPolicyOn,
  currencyCode,
  timesheetDays,
}: {
  payroll: TimesheetPayrollSummary
  draft: TimesheetDraft
  timeZone: string
  extrasMode: 'raw' | 'export'
  /** 1.44.0: the organisation's paid day (`weekdayPaidHours`); required, no 8-hour default. */
  standardDayHours: number
  /** 1.19.0: the paid day in effect on a line's own day, for a signed line's day units. Missing: `standardDayHours`. */
  standardDayHoursOn?: (date: Date) => number
  /** 1.70.0: the working hours in effect on a line's own day, for a Full day / AM / PM line's times. Missing: the slot name. */
  dayPolicyOn?: (date: Date) => OrgPayrollTimePolicy
  /** Organisation currency (`formatMoney`). Leave rows are never on the invoice. */
  currencyCode?: string
  /** Rulebook 1.11.0 `timesheetDaysForPerson`: rows on another (PAYE) day are left out. */
  timesheetDays?: ReadonlyArray<string> | null
}): TimesheetInvoiceLine[] {
  const dateOf = (key: string) => dateFromDayKeyInZone(key, timeZone)
  return timesheetDocumentLines(
    {
      sheet: timesheetSheetFields(draft),
      lines: payroll.lineItems.map((line) => ({ ...line, dateMs: new Date(line.date).getTime() })),
      timeZone,
      extrasMode: extrasMode === 'export' ? 'decided' : 'raw',
      currency: currencyCode,
      standardDayHours,
      timesheetDays: timesheetDays ?? null,
      // Rulebook 1.45.0: the draft is the loaded copy; its entries carry the reader's fingerprints.
      entryFingerprints: draftEntryFingerprints(draft),
    },
    {
      ...(dayPolicyOn ? { policyOn: (key: string) => dayPolicyOn(dateOf(key)) } : {}),
      ...(standardDayHoursOn ? { standardDayHoursOn: (key: string) => standardDayHoursOn(dateOf(key)) } : {}),
    }
  )
}

/** The rows' total in pennies (`timesheetDocumentTotal`), so the PDF's total equals the timesheet's. */
export function invoiceLinesTotal(lines: TimesheetInvoiceLine[]): number {
  return timesheetDocumentTotal(lines)
}

// Transactional: no marketing content
export function managerExportEmailHTML({
  recipientName,
  weekTitle,
  paymentRunStamp,
  organizationName,
  attachmentNames,
  downloadLinks = [],
  timesheetCount,
  attached = true,
}: {
  recipientName: string
  weekTitle: string
  paymentRunStamp: string
  organizationName: string
  attachmentNames: string[]
  downloadLinks?: Array<{ fileName: string; url: string }>
  timesheetCount: number
  /** False when the PDFs are too large to attach and the email has only their links. */
  attached?: boolean
}): string {
  const list =
    downloadLinks.length === 0
      ? attachmentNames.map((name) => escapeHtml(name))
      : downloadLinks.map((link) => emailLink(escapeHtml(link.url), escapeHtml(link.fileName)))
  const noun = timesheetCount === 1 ? 'is' : 'are'
  const pdfWord = timesheetCount === 1 ? '' : 's'
  const attachNote =
    downloadLinks.length === 0
      ? `${timesheetCount} signed-off timesheet PDF${pdfWord} for payment run ${emailStrong(escapeHtml(paymentRunStamp), 'ink')} (${escapeHtml(weekTitle)}) from ${emailStrong(escapeHtml(organizationName), 'ink')} ${noun} attached for your records.`
      : `${timesheetCount} signed-off timesheet PDF${pdfWord} for payment run ${emailStrong(escapeHtml(paymentRunStamp), 'ink')} (${escapeHtml(weekTitle)}) from ${emailStrong(escapeHtml(organizationName), 'ink')} ${noun} ${attached ? 'attached, with backup download links below' : 'at the download links below'}.`
  return emailDocument({
    title: 'Signed timesheets for filing',
    maxWidth: 720,
    body: [
      emailHeading('Signed timesheets for filing'),
      emailText(`Hello ${escapeHtml(recipientName)},`),
      emailText(attachNote),
      emailText(`Each file is named: <em>User Name timesheet for payment run date ${escapeHtml(paymentRunStamp)}</em>.`),
      emailList(list),
      emailText(
        'These timesheets were counter-signed and exported from Operative Timesheets → Signed off.',
        'muted',
        'margin:0;'
      ),
    ].join('\n'),
  })
}

/** Browser/Node helper so Email and export can send the same PDF bytes iOS attaches. */
export function pdfBytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
