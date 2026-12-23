/**
 * iOS parity source: Views/InvoicingView.swift InvoicePDFBuilder (HTML/print stand-in).
 * Web cannot attach a native PDF through sendProjectPlannerEmail; this document
 * matches the iOS invoice page layout so Print → Save as PDF is the same content.
 */
import { formatCurrency } from '@/lib/weekly-report/weeklyReportPayroll'
import { TIMESHEET_DOCUMENT_NUMBER_LABEL, TIMESHEET_DOCUMENT_TITLE, TIMESHEET_DOCUMENT_TOTAL_LABEL } from '@/lib/canonical/timesheetClarity'
import { currentOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import { orgDayHours, payLineDisplay, readStoredRates } from '@/lib/timesheets/payBasis'
import { formatPaymentPeriodLine } from '@/lib/timesheets/paymentRunCopy'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { TIMESHEET_DOCUMENT_PERIOD_LABEL, timesheetDocument } from '@/lib/canonical/timesheetDocument'
import { timesheetGeneratedFileName } from '@/lib/canonical/timesheetExport'
import type { TimesheetSubject } from '@/lib/timesheets/timesheetWeekUtils'
import type { TimesheetInvoiceLine } from '@/lib/timesheets/timesheetExport'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function timesheetInvoiceFileName(userName: string, generatedAt: Date = new Date()): string {
  return timesheetGeneratedFileName(userName, generatedAt.getTime(), 'html')
}

export function buildTimesheetInvoiceHtml({
  organizationName,
  subject,
  weekStart,
  weekEnd,
  totalHours,
  totalDays,
  amount,
  vatNumber,
  utrNumber,
  lines,
  timeZone = organizationZoneOr(),
  standardDayHours,
  generatedAt = new Date(),
  documentTitle = TIMESHEET_DOCUMENT_TITLE,
  periodMetaLabel = TIMESHEET_DOCUMENT_PERIOD_LABEL,
  totalLabel = TIMESHEET_DOCUMENT_TOTAL_LABEL,
  notes = [],
  currencyCode = currentOrganizationCurrency(),
  invoiceNumber = '',
  revisionNote = '',
}: {
  organizationName: string
  subject: TimesheetSubject
  weekStart: Date
  weekEnd: Date
  totalHours: number
  totalDays: number
  amount: number | null
  vatNumber?: string
  utrNumber?: string
  lines?: TimesheetInvoiceLine[]
  timeZone?: string
  /** 1.44.0: the organisation's paid day (`weekdayPaidHours`); required, no 8-hour default. */
  standardDayHours: number
  generatedAt?: Date
  documentTitle?: string
  periodMetaLabel?: string
  totalLabel?: string
  notes?: string[]
  /** Organisation currency (`formatMoney`). */
  currencyCode?: string
  /** Rulebook 1.55.0: `timesheetInvoiceNumberForRevision` ("TS-20261101-6A9632-REV1"). */
  invoiceNumber?: string
  /** Rulebook 1.55.0: "REV 1 · +£44.12 from the previous version" (`timesheetRevisionLabel`, `timesheetRevisionDifference`). */
  revisionNote?: string
}): string {
  // Rulebook 1.142.0 (P235): every word and row is `timesheetDocument`; this page only lays it out.
  const model = timesheetDocument({
    organizationName,
    personName: subject.name,
    startDayKey: dayKey(weekStart, timeZone),
    endDayKey: dayKey(weekEnd, timeZone),
    timeZone,
    generatedAtMs: generatedAt.getTime(),
    lines: lines ?? [],
    amount,
    currency: currencyCode,
    notes,
    vatNumber,
    utrNumber,
    invoiceNumber,
    revisionNote,
    title: documentTitle,
    periodLabel: periodMetaLabel,
    totalLabel,
  })
  const period = formatPaymentPeriodLine(weekStart, weekEnd, timeZone)
  const stored = readStoredRates(subject)
  const standard = orgDayHours(standardDayHours)
  const fallbackPay = payLineDisplay({
    payBasis: stored.payBasis === 'hourly' ? 'hourly' : 'day',
    paidHours: stored.payBasis === 'hourly' ? totalHours : totalDays > 0 ? totalDays * standard : totalHours,
    standardDayHours: standard,
    rate:
      stored.payBasis === 'hourly'
        ? stored.hourlyRate
        : stored.dayRate,
    pay: amount ?? 0,
    currencyCode,
  }).equation
  const rows =
    model.rows.length > 0
      ? model.rows
          .map(
            (line) => `<tr>
      <td>
        <div class="date">${escapeHtml(line.date)}</div>
        <div class="muted">${escapeHtml(line.jobNumber)}</div>
      </td>
      <td>
        <div class="project">${escapeHtml(line.name)}</div>
        <div class="muted">${escapeHtml(line.details)}</div>
      </td>
      <td class="amount">${escapeHtml(line.amountText)}</td>
    </tr>`
          )
          .join('')
      : `<tr>
      <td>
        <div class="date">${escapeHtml(period)}</div>
        <div class="muted">Labour</div>
      </td>
      <td>
        <div class="project">${escapeHtml(fallbackPay)}</div>
      </td>
      <td class="amount">${amount != null ? escapeHtml(formatCurrency(amount, currencyCode)) : '—'}</td>
    </tr>`

  const metaCell = (label: string) => {
    const cell = model.metaRows.flat().find((entry) => entry?.label === label)
    return cell ? `<div><div class="label">${escapeHtml(cell.label)}</div><div class="value">${escapeHtml(cell.value)}</div></div>` : ''
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(documentTitle)} — ${escapeHtml(subject.name)}</title>
  <style>
    @page { size: A4; margin: 28px; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0E1F33;
      margin: 0;
      font-size: 12px;
      line-height: 1.4;
    }
    h1 { font-size: 31px; font-weight: 700; margin: 0; }
    .brand { font-size: 10px; font-weight: 700; color: #2BBBEF; margin-top: 8px; }
    .rule { height: 1.6px; background: #0E1F33; margin: 12px 0; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 18px; margin-bottom: 18px; }
    .label { font-size: 9px; font-weight: 700; letter-spacing: 0.04em; color: #8A8A8E; text-transform: uppercase; }
    .value { font-size: 12.5px; font-weight: 600; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    thead th {
      background: #0E1F33;
      color: #fff;
      font-size: 9.5px;
      font-weight: 700;
      text-align: left;
      padding: 7px 10px;
    }
    td { vertical-align: top; padding: 8px 10px; border-top: 0.8px solid #EDEDED; }
    .date { font-size: 10.5px; font-weight: 700; }
    .project { font-size: 11.5px; font-weight: 600; }
    .muted { font-size: 9.5px; color: #5C6B80; margin-top: 2px; }
    .amount { text-align: right; font-size: 11.5px; font-weight: 700; white-space: nowrap; width: 90px; }
    .total {
      margin-top: 14px;
      background: linear-gradient(90deg, #13263E, #0A1527);
      color: #fff;
      border-radius: 12px;
      padding: 14px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 15px;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(model.title)}</h1>
  <div class="brand">${escapeHtml(model.brand)}</div>
  <div class="rule"></div>
  <div class="meta">
    ${metaCell('Company')}
    ${metaCell('Name')}
    ${metaCell('Generated')}
    ${metaCell(periodMetaLabel)}
    ${metaCell(TIMESHEET_DOCUMENT_NUMBER_LABEL)}
    ${metaCell('Revision')}
    ${metaCell('VAT number')}
    ${metaCell('UTR number')}
  </div>
  <table>
    <thead>
      <tr><th>${escapeHtml(model.columns[0])}</th><th>${escapeHtml(model.columns[1])}</th><th style="text-align:right">${escapeHtml(model.columns[2])}</th></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <div class="total"><span>${escapeHtml(model.totalLabel)}</span><span>${escapeHtml(model.totalText)}</span></div>
  ${
    model.notes.length
      ? `<h2 style="font-size:12px;margin:18px 0 8px;">${escapeHtml(model.notesTitle)}</h2>${model.notes
          .map((note) => `<p class="muted">• ${escapeHtml(note)}</p>`)
          .join('')}`
      : ''
  }
</body>
</html>`
}

export function downloadTimesheetInvoice(html: string, filename: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function printTimesheetInvoice(html: string): void {
  const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700')
  if (!printWindow) {
    downloadTimesheetInvoice(html, 'Timesheet.html')
    return
  }
  printWindow.document.open()
  printWindow.document.write(html)
  printWindow.document.close()
  printWindow.focus()
  printWindow.onload = () => printWindow.print()
}
