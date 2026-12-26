import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { SITE_AUDIT_REPORT_FIXTURE_EXPECTED, SITE_AUDIT_REPORT_FIXTURE_INPUTS, siteAuditReportInput, siteAuditReportLayout } from '@/lib/canonical'
import { renderSiteAuditReportPdf, type SiteAuditReportDrawLog } from './siteAuditReportPdf'

test('web draws every op of the shared site audit layout, page for page (rulebook 1.68.0 §29)', async () => {
  for (const { name, input } of SITE_AUDIT_REPORT_FIXTURE_INPUTS) {
    const expected = SITE_AUDIT_REPORT_FIXTURE_EXPECTED.find((row) => row.name === name)!
    const log: SiteAuditReportDrawLog = []
    const bytes = await renderSiteAuditReportPdf(siteAuditReportLayout(input), {}, log)
    assert.equal(log.length, expected.opCount, name)
    const drawnText = expected.pages.map((_, index) => log.filter((entry) => entry.page === index + 1 && entry.kind === 'text').map((entry) => entry.text))
    assert.deepEqual(drawnText, expected.pages, name)
    const reread = await PDFDocument.load(bytes)
    assert.equal(reread.getPageCount(), expected.pageCount, name)
  }
})

test('1.193.0: half an emoji in a name, a title or the file’s own details never stops the report', async () => {
  const cut = 'Sam \ud83d Lee'
  const audit = { projectJobNumber: 'C1', projectName: cut, type: cut, authorName: cut, dateMs: Date.parse('2026-07-01T10:00:00Z'), items: [{ id: 'i', title: cut, comments: cut, assignee: cut }] }
  for (const drawsAllLetters of [true, undefined]) {
    const layout = siteAuditReportLayout(siteAuditReportInput({ audit, organizationName: cut, timeZone: 'Europe/London', drawsAllLetters }))
    const bytes = await renderSiteAuditReportPdf({ ...layout, info: { title: cut, author: cut, subject: cut } }, {})
    assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 1)
  }
})
