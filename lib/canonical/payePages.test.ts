import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  OFFLINE_ACTIONS,
  PAYE_CLAIM_REPORT_CAPTIONS,
  PAYE_PAGES_COPY,
  claimEvidenceHeadingText,
  offlineAvailability,
  overtimeReportsNewestFirst,
  overtimeRequestTitle,
  payeClaimEvidencePagesText,
  payeClaimReportNotice,
  payePayrunPaidText,
  payeRangeText,
  savedReportTimeText,
  siteAuditReportPageLabel,
} from './index'

test('P277: the pages’ words and ranges', () => {
  assert.equal(PAYE_PAGES_COPY.currentPayrun, 'Current PAYE payrun')
  assert.equal(PAYE_PAGES_COPY.pastPayruns, 'Past PAYE payruns')
  assert.equal(PAYE_PAGES_COPY.customRange, 'Custom date range')
  assert.equal(PAYE_PAGES_COPY.noPastPayruns, 'No past PAYE payruns yet.')
  assert.equal(PAYE_PAGES_COPY.savedOvertimeReports, 'Saved overtime reports')
  assert.equal(PAYE_PAGES_COPY.savedReportsFailed, 'Saved reports could not be loaded.')
  assert.equal(payeRangeText({ start: '2026-10-26', end: '2026-11-25' }), '26 Oct – 25 Nov')
  assert.equal(payePayrunPaidText('2026-11-25'), 'Paid 25 Nov')
  assert.equal(overtimeRequestTitle({ start: '2026-10-26', end: '2026-11-25' }), 'Overtime request · 26 Oct – 25 Nov')
})

test('a saved report’s time is the company’s, whatever zone the device is in', () => {
  const at = Date.UTC(2026, 5, 24, 23, 5) // 25 June 00:05 in London, 24 June 19:05 in New York
  assert.equal(savedReportTimeText({ generatedAtMs: at, timeZone: 'Europe/London' }), '25 Jun 2026, 00:05')
  assert.equal(savedReportTimeText({ generatedAtMs: at, timeZone: 'America/New_York' }), '24 Jun 2026, 19:05')
  assert.equal(savedReportTimeText({ generatedAtMs: at, timeZone: 'Europe/London', dayOnly: true }), '25 Jun 2026')
  assert.equal(savedReportTimeText({ generatedAtMs: null, timeZone: 'Europe/London' }), '')
  assert.equal(savedReportTimeText({ generatedAtMs: at }), '25 Jun 2026, 00:05', 'no zone reads as London (§1)')
  assert.equal(PAYE_PAGES_COPY.savedReportSaving, 'saving…')
})

test('P276: newest first exactly as the website sorted them; the list given is not changed', () => {
  const old = (rows: Array<{ id: number; generatedAtMs: number | null }>) => [...rows].sort((a, b) => (b.generatedAtMs ?? 0) - (a.generatedAtMs ?? 0))
  let seed = 7
  const next = () => (seed = (seed * 48271) % 2147483647)
  for (let round = 0; round < 500; round += 1) {
    const rows = Array.from({ length: next() % 12 }, (_, id) => ({ id, generatedAtMs: next() % 5 === 0 ? null : next() % 6 }))
    const before = JSON.stringify(rows)
    assert.deepEqual(overtimeReportsNewestFirst(rows), old(rows))
    assert.equal(JSON.stringify(rows), before)
  }
  assert.deepEqual(overtimeReportsNewestFirst(null), [])
})

test('P91: overtime, claims, timesheet saves, exports and reports need a connection', () => {
  for (const id of ['overtime.send', 'overtime.withdraw', 'overtime.decide', 'overtime.report', 'paye_claims.save', 'paye_claims.review', 'paye_claims.report', 'timesheets.save', 'timesheets.export', 'timesheets.revision', 'weekly_report.generate']) {
    assert.ok(id in OFFLINE_ACTIONS, id)
    assert.equal(offlineAvailability(id), 'onlineOnly', id)
  }
})

test('P92: the evidence heading', () => {
  assert.equal(claimEvidenceHeadingText({ kind: 'expense' }), 'Evidence (at least one)')
  assert.equal(claimEvidenceHeadingText({ kind: 'priceWork' }), 'Evidence (optional)')
})

test('P94: after a claim report, and the report’s captions, page lines and page numbers', () => {
  assert.equal(payeClaimReportNotice({ pdfMade: true, notDrawn: 0, delivery: 'downloaded' }), 'Report downloaded. Send it to payroll yourself.')
  assert.equal(payeClaimReportNotice({ pdfMade: true, notDrawn: 2, delivery: 'downloaded' }), 'Report downloaded. 2 piece(s) of evidence could not be shown in the PDF and are listed instead.')
  assert.equal(payeClaimReportNotice({ pdfMade: true, delivery: 'shared' }), 'Report ready. Send it to payroll yourself.')
  assert.equal(payeClaimReportNotice({ pdfMade: false, notDrawn: 2, delivery: 'shared' }), 'The report was saved but the PDF could not be made.')
  assert.equal(payeClaimEvidencePagesText(1), "The file's page follows.")
  assert.equal(payeClaimEvidencePagesText(3), "The file's 3 pages follow.")
  assert.equal(siteAuditReportPageLabel(2, 3), 'Page 2 of 3')
  assert.deepEqual(Object.values(PAYE_CLAIM_REPORT_CAPTIONS), ['Company', 'Name', 'Generated', 'Period', 'Items', 'Evidence', 'Date', 'Job number', 'Amount', 'Approved by', 'Agreed with'])
})
