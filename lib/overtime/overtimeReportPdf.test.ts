/** Rulebook 1.33.0 §25: the overtime report PDF in the invoice family — builds, paginates, draws declined and out-of-date reports. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { inflateSync } from 'node:zlib'
import { PDFDocument, PDFRawStream } from 'pdf-lib'
import { parseOvertimeReportDocument } from '@/lib/canonical'
import { OWNER_CASE_NOW, OWNER_CASE_THEN, REPORT_TIMES_ZONE, reportTimesOrganization, reportTimesSnapshot } from '@/lib/canonical/overtimeReportTimes.samples'
import { buildOvertimeReportPdf } from '@/lib/overtime/overtimeReportPdf'

const line = (i: number) => ({ bookingId: `B${i}`, dayKey: '2026-11-04', jobNumber: 'J-1042', jobName: 'Riverside Flats – Block “A”', start: '06:30', end: '14:00', clockHours: 1, multiplier: 1.5, breakHours: 0, overtimeHours: 1.5, text: '1h × 1.5 = 1.5h' })

test('overtime report PDF: one page for a short report, more pages for a long one, declined and out of date drawn', async () => {
  const short = parseOvertimeReportDocument('R1', { userId: 'sam', userName: 'Sam Żółć', companyName: 'Acme', rangeStart: '2026-10-26', rangeEnd: '2026-11-25', lines: [line(1)], generatedBy: 'sam', generatedAt: Date.UTC(2026, 10, 6, 14, 5) })
  assert.equal((await PDFDocument.load(await buildOvertimeReportPdf(short, { timeZone: 'Europe/London' }))).getPageCount(), 1)
  const long = { ...short, lines: Array.from({ length: 40 }, (_, i) => ({ ...line(i), ...(i === 0 ? { declined: true, declinedByName: 'Lee' } : {}) })), outOfDate: true }
  assert.ok((await PDFDocument.load(await buildOvertimeReportPdf(long))).getPageCount() >= 2)
  const empty = { ...short, lines: [] }
  assert.equal((await PDFDocument.load(await buildOvertimeReportPdf(empty))).getPageCount(), 1)
})

/** The words drawn, one per piece of text (the plain letters of the built-in font). */
async function words(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  return doc.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) => (object instanceof PDFRawStream ? [object] : []))
    .map((stream) => {
      try {
        return inflateSync(stream.contents).toString('latin1')
      } catch {
        return ''
      }
    })
    .flatMap((text) => [...text.matchAll(/<([0-9A-F]+)> Tj/g)])
    .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1').replaceAll('\x96', '–'))
    .join(' | ')
}

test('1.194.2: the PDF shows the overtime times, before and after the working day as two rows, and the out-of-date note', async () => {
  const pdf = (report: ReturnType<typeof reportTimesSnapshot>, extra: Parameters<typeof buildOvertimeReportPdf>[1] = {}) =>
    buildOvertimeReportPdf(report, { timeZone: REPORT_TIMES_ZONE, organization: reportTimesOrganization(), ...extra }).then(words)
  const both = await pdf(reportTimesSnapshot([OWNER_CASE_NOW]))
  for (const text of ['06:15–07:00', '0.75h × 1.5 = 1.13h', '16:00–20:00', '4h × 1.5 = 6h', '7.13h']) assert.ok(both.includes(text), `${text} in ${both}`)
  assert.ok(!both.includes('06:15–20:00') && !both.includes('Out of date'), both)
  // The owner's case: the saved report keeps its figures and says the booking changed since.
  const old = await pdf(reportTimesSnapshot([OWNER_CASE_THEN]), { outOfDate: true })
  for (const text of ['16:00–20:00', '4h × 1.5 = 6h', 'Out of date']) assert.ok(old.includes(text), `${text} in ${old}`)
  assert.ok(!old.includes('07:00–20:00'), old)
  // Working hours put right since: the booking's times, named as such.
  const booked = await pdf(reportTimesSnapshot([OWNER_CASE_NOW]), { organization: reportTimesOrganization('07:30') })
  assert.ok(/Booked( \| | )06:15–20:00/.test(booked), booked)
})
