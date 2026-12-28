import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import * as XLSX from 'xlsx'
import { buildWeeklyReportHtml, buildWeeklyReportSpreadsheetXml, buildWeeklyReportXlsx } from './weeklyReportGenerator.ts'
import { buildWeeklyReportPdf } from './weeklyReportPdf.ts'
import type { WeeklyReportData } from './weeklyReportData.ts'
import { weeklyReportSections } from './weeklyReportSections.ts'

test('weekly report spreadsheet includes iOS section titles and named sub contractors', () => {
  const data: WeeklyReportData = {
    organizationName: 'Raccord MEP',
    reportPeriod: {
      start: new Date('2026-09-14T00:00:00Z'),
      end: new Date('2026-09-20T00:00:00Z'),
      label: '14–20 Sep 2026',
    },
    invoicingPeriodLabel: 'Sep 2026',
    generatedAt: new Date('2026-09-21T12:00:00Z'),
    warnings: [],
    projectGroups: [],
    allProjectWorkTotal: 0,
    subContractorRows: [
      {
        projectName: 'Lowndes',
        jobNumber: 'C984',
        subContractor: 'Acme Electrical',
        people: 'Jane Smith',
        type: 'Electrical',
        time: 'FULL DAY',
        days: 1,
      },
    ],
    subContractorTotal: 1,
    annualLeaveRows: [],
    annualLeaveTotal: 0,
    managerScheduleRows: [],
    managerScheduleTotal: 0,
    priceWorkRows: [],
    priceWorkTotal: 0,
    expenseRows: [],
    expenseTotal: 0,
    paySummary: [
      {
        personId: 'a',
        person: 'Alice',
        role: 'Engineer',
        lines: [{ kind: 'weekdayStandard', payBasis: 'day', dates: '14–20 Sep', startDayKey: '2026-09-14', endDayKey: '2026-09-20', line: 'Weekday standard', hours: 17, days: 2, rate: 200, rateText: '£200.00/day', pay: 400, source: 'live', divisor: 8.5, multiplier: null }],
        personTotal: 400,
        check: { state: 'signed', label: 'Timesheet: Signed · Timesheet £400.00 ✓', tone: 'good', invoiceTotal: 400, reportTotal: 400, matches: true, changedSinceSigned: false, partialRun: false },
      },
      {
        personId: 'b',
        person: 'Bob',
        role: 'Engineer',
        lines: [{ kind: 'weekdayStandard', payBasis: 'day', dates: '14–20 Sep', startDayKey: '2026-09-14', endDayKey: '2026-09-20', line: 'Weekday standard', hours: 8.5, days: 1, rate: 180, rateText: '£180.00/day', pay: 180, source: 'live', divisor: 8.5, multiplier: null }],
        personTotal: 180,
        check: { state: 'signed', label: 'Timesheet: Signed · Timesheet £150.00 · report £180.00', tone: 'warn', invoiceTotal: 150, reportTotal: 180, matches: false, changedSinceSigned: false, partialRun: false },
      },
    ],
    grandTotal: 580,
    payeOvertimeRows: [{ person: 'Sam Paye', jobNumber: 'J-1042', jobName: 'Riverside Flats', overtimeHours: 1.5, label: 'Sam Paye · J-1042 · 1.5h' }],
    payeOvertimeTotal: 1.5,
  }
  const xml = buildWeeklyReportSpreadsheetXml(data)
  assert.match(xml, /WEEKLY REPORT/)
  assert.match(xml, /Warnings Summary/)
  assert.match(xml, /Project Breakdown/)
  assert.match(xml, /Sub Contractors/)
  // Rulebook 1.51.0 (Q4f): the Excel file shows the same rows as the screen and PDF (People included).
  assert.match(xml, /People/)
  assert.match(xml, /Jane Smith/)
  assert.match(xml, /Pay Summary/)
  // Q1 columns and the Q2 check line.
  assert.match(xml, /<Data ss:Type="String">Dates<\/Data>/)
  assert.match(xml, /Timesheet: Signed · Timesheet £400\.00 ✓/)
  assert.match(xml, /Timesheet £150\.00 · report £180\.00/)
  const html = buildWeeklyReportHtml(data)
  assert.match(html, /<tr class="warn">.*Timesheet £150\.00 · report £180\.00/)
  // Rulebook 1.29.0 §7: the PAYE overtime section (hours only).
  assert.match(xml, /PAYE overtime/)
  assert.match(xml, /Sam Paye/)
  assert.match(xml, /1\.5h/)
  const pay = xml.split('Pay Summary')[1] || ''
  const alice = pay.indexOf('Alice total')
  const bob = pay.indexOf('>Bob<')
  assert.ok(alice >= 0 && bob > alice)
  assert.match(pay.slice(alice, bob), /Timesheet: Signed/)
})

test('Pay Summary: a blank row after each person (total, then check line), before the next person and the Grand Total', () => {
  const line = (pay: number) => ({ kind: 'weekdayStandard' as const, payBasis: 'day' as const, dates: '14–20 Sep', startDayKey: '2026-09-14', endDayKey: '2026-09-20', line: 'Weekday standard', hours: 8.5, days: 1, rate: pay, rateText: `£${pay}.00/day`, pay, source: 'live' as const, divisor: 8.5, multiplier: null })
  const data = {
    ...payOrderData(),
    paySummary: [
      { personId: 'a', person: 'Alice', role: 'Operative', lines: [line(200), line(200)], personTotal: 400, check: { state: 'signed', label: 'Timesheet: Signed · Timesheet £400.00 ✓', tone: 'good', invoiceTotal: 400, reportTotal: 400, matches: true, changedSinceSigned: false, partialRun: false } },
      { personId: 'b', person: 'Bob', role: 'Operative', lines: [line(180)], personTotal: 180 },
      { personId: 'c', person: 'Cara', role: 'Manager', lines: [line(250)], personTotal: 250, check: { state: 'signed', label: 'Timesheet: Signed · Timesheet £200.00 · report £250.00', tone: 'warn', invoiceTotal: 200, reportTotal: 250, matches: false, changedSinceSigned: false, partialRun: false } },
    ],
    grandTotal: 830,
  } as WeeklyReportData
  const section = weeklyReportSections(data).find((entry) => entry.key === 'paySummary')!
  const shape = section.rows.map((row) =>
    row.every((cell) => cell === '') ? 'blank' : row[0] && !row[0].endsWith(' total') ? `line ${row[0]}` : row[0].endsWith(' total') ? row[0] : row[3].startsWith('Timesheet:') ? 'check' : row[6]
  )
  assert.deepEqual(shape, [
    'line Alice', 'line Alice', 'Alice total', 'check', 'blank',
    'line Bob', 'Bob total', 'blank',
    'line Cara', 'Cara total', 'check', 'blank',
    'Grand Total',
  ])
  assert.equal(section.rows.length, section.tones?.length)
  // Blank rows carry no tone and every column, so no figure moves.
  for (const [index, row] of section.rows.entries()) {
    if (row.every((cell) => cell === '')) {
      assert.equal(row.length, section.headers.length)
      assert.equal(section.tones?.[index], null)
    }
  }
  assert.deepEqual(section.rows.filter((row) => row[0].endsWith(' total') || row[6] === 'Grand Total').map((row) => row[7]), ['£400.00', '£180.00', '£250.00', '£830.00'])
  // Excel: the same order, one empty row between people.
  const xml = buildWeeklyReportSpreadsheetXml(data)
  const pay = (xml.split('>Pay Summary<')[1] || '').split('</Table>')[0]
  const rows = pay.match(/<Row>.*?<\/Row>/g) ?? []
  const blank = (row: string) => !/<Data ss:Type="String">[^<]+<\/Data>/.test(row)
  const at = (text: string) => rows.findIndex((row) => row.includes(`>${text}<`))
  assert.ok(blank(rows[at('Alice total') + 2]) && rows[at('Alice total') + 1].includes('Timesheet: Signed'))
  assert.ok(blank(rows[at('Bob total') + 1]))
  assert.ok(blank(rows[at('Grand Total') - 1]))
  assert.ok(at('Grand Total') > at('Cara total'))
  // HTML and PDF draw the blank as a gap.
  assert.equal((buildWeeklyReportHtml(data).match(/<tr class="gap">/g) ?? []).length, 3)
})

test('Excel (.xlsx): each person total, the Grand Total and every section total row are bold; nothing else is', async () => {
  // Owner request 8 Dec 2026 (checklist 1.214). Layout only: the same cells as before.
  const line = (pay: number) => ({ kind: 'weekdayStandard' as const, payBasis: 'day' as const, dates: '14–20 Sep', startDayKey: '2026-09-14', endDayKey: '2026-09-20', line: 'Weekday standard', hours: 8.5, days: 1, rate: pay, rateText: `£${pay}.00/day`, pay, source: 'live' as const, divisor: 8.5, multiplier: null })
  const data = {
    ...payOrderData(),
    subContractorRows: [{ projectName: 'Lowndes', jobNumber: 'C984', subContractor: 'Acme Electrical', people: 'Jane Smith', type: 'Electrical', time: 'FULL DAY', days: 1 }],
    subContractorTotal: 1,
    paySummary: [
      { personId: 'a', person: 'Alice', role: 'Operative', lines: [line(200), line(200)], personTotal: 400, check: { state: 'signed', label: 'Timesheet: Signed · Timesheet £400.00 ✓', tone: 'good', invoiceTotal: 400, reportTotal: 400, matches: true, changedSinceSigned: false, partialRun: false } },
      { personId: 'b', person: 'Bob', role: 'Operative', lines: [line(180)], personTotal: 180 },
    ],
    grandTotal: 580,
  } as WeeklyReportData
  const bytes = new Uint8Array(await buildWeeklyReportXlsx(data))
  const parts = unzipSync(bytes)
  // Style 1 is the bold font.
  const styles = strFromU8(parts['xl/styles.xml'])
  const fonts = styles.match(/<font>.*?<\/font>/g) ?? []
  const xfs = (styles.split('<cellXfs')[1] ?? '').match(/<xf [^>]*>/g) ?? []
  const boldFontId = Number(/fontId="(\d+)"/.exec(xfs[1])?.[1])
  assert.match(fonts[boldFontId], /<b\/>/)
  assert.doesNotMatch(fonts[Number(/fontId="(\d+)"/.exec(xfs[0])?.[1])], /<b\/>/)
  // Which rows are bold, read from the sheet itself.
  const sheet = strFromU8(parts['xl/worksheets/sheet1.xml'])
  const rows = sheet.match(/<row [^>]*>.*?<\/row>/g) ?? []
  const text = (row: string) => (row.match(/<t[^>]*>([^<]*)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, ''))
  const bold = rows.filter((row) => / s="1"/.test(row)).map((row) => text(row).join('|'))
  const totalRows = weeklyReportSections(data).flatMap((section) => section.rows.filter((_, index) => section.tones?.[index] === 'total'))
  assert.deepEqual(bold, totalRows.map((row) => row.filter(Boolean).join('|')))
  assert.deepEqual(bold.slice(-3), ['Alice total|£400.00', 'Bob total|£180.00', 'Grand Total|£580.00'])
  assert.ok(bold.includes('Sub Contractor total|1.00'))
  // Every cell in a bold row is bold.
  for (const row of rows.filter((entry) => / s="1"/.test(entry))) assert.equal((row.match(/<c /g) ?? []).length, (row.match(/ s="1"/g) ?? []).length)
  // Excel and SheetJS open it and read the same text as the SpreadsheetML.
  const book = XLSX.read(bytes, { type: 'array' })
  assert.deepEqual(book.SheetNames, ['Weekly Report'])
  const grid = XLSX.utils.sheet_to_json<string[]>(book.Sheets['Weekly Report'], { header: 1, blankrows: false })
  assert.ok(grid.some((row) => row[0] === 'Alice total' && row[7] === '£400.00'))
  assert.ok(grid.some((row) => row[6] === 'Grand Total' && row[7] === '£580.00'))
  // The SpreadsheetML marks the same rows bold.
  const xml = buildWeeklyReportSpreadsheetXml(data)
  assert.match(xml, /<Style ss:ID="total"><Font ss:Bold="1"\/><\/Style>/)
  assert.match(xml, /<Cell ss:StyleID="total"><Data ss:Type="String">Alice total<\/Data>/)
  assert.doesNotMatch(xml, /<Cell ss:StyleID="total"><Data ss:Type="String">Alice<\/Data>/)
})

function payOrderData(): WeeklyReportData {
  return {
    organizationName: 'Raccord MEP',
    reportPeriod: { start: new Date('2026-09-14T00:00:00Z'), end: new Date('2026-09-20T00:00:00Z'), label: '14–20 Sep 2026' },
    invoicingPeriodLabel: 'Sep 2026',
    generatedAt: new Date('2026-09-21T12:00:00Z'),
    warnings: [],
    projectGroups: [],
    allProjectWorkTotal: 0,
    subContractorRows: [],
    subContractorTotal: 0,
    annualLeaveRows: [],
    annualLeaveTotal: 0,
    managerScheduleRows: [],
    managerScheduleTotal: 0,
    priceWorkRows: [],
    priceWorkTotal: 0,
    expenseRows: [],
    expenseTotal: 0,
    paySummary: [],
    grandTotal: 0,
    payeOvertimeRows: [],
    payeOvertimeTotal: 0,
  }
}

test('weekly report pdf downloads as a coloured PDF document', async () => {
  const data: WeeklyReportData = {
    organizationName: 'Raccord MEP',
    reportPeriod: {
      start: new Date('2026-09-14T00:00:00Z'),
      end: new Date('2026-09-20T00:00:00Z'),
      label: '14–20 Sep 2026',
    },
    invoicingPeriodLabel: 'Sep 2026',
    generatedAt: new Date('2026-09-21T12:00:00Z'),
    warnings: [],
    projectGroups: [],
    allProjectWorkTotal: 0,
    subContractorRows: [],
    subContractorTotal: 0,
    annualLeaveRows: [],
    annualLeaveTotal: 0,
    managerScheduleRows: [],
    managerScheduleTotal: 0,
    priceWorkRows: [],
    priceWorkTotal: 0,
    expenseRows: [],
    expenseTotal: 0,
    paySummary: [],
    grandTotal: 0,
    payeOvertimeRows: [],
    payeOvertimeTotal: 0,
  }
  const bytes = await buildWeeklyReportPdf(data)
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-')
  assert.ok(bytes.byteLength > 1000)
  // 1.193.0: a long name goes on over more lines of its row, and š, ž and Œ are letters of Helvetica too.
  const { PDFDocument, PDFRawStream } = await import('pdf-lib')
  const { inflateSync } = await import('node:zlib')
  const words = async (report: WeeklyReportData) => {
    const doc = await PDFDocument.load(await buildWeeklyReportPdf(report))
    const text = doc.context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream ? [Buffer.from(object.contents)] : [])).map((stream) => { try { return inflateSync(stream).toString('latin1') } catch { return '' } }).join('')
    return [...text.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => new TextDecoder('windows-1252').decode(Buffer.from(hex, 'hex')))
  }
  const person = 'Žofie Maximiliana Alexandrina Featherstonehaugh Montgomery Šimková'
  const row = { person, title: 'Extra', jobNumber: 'J-1', date: '14 Sep', details: 'Œuvre', amount: 10 }
  const drawn = await words({ ...data, organizationName: 'Dvorák & Šimek', priceWorkRows: [row] })
  assert.ok(drawn.includes('Dvorák & Šimek'))
  assert.ok(drawn.join(' ').includes(person), drawn.join(' | '))
  assert.ok(!drawn.some((line) => line.includes('...')))
  // Rulebook 1.203.2 §29.1: the company logo at the right of the band; a long name gets smaller beside it, and one line stays.
  const logo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(logo, { headers: { 'content-type': 'image/png' } })) as never
  try {
    const pictures = async (report: WeeklyReportData) =>
      (await PDFDocument.load(await buildWeeklyReportPdf(report))).context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && String(object.dict).includes('/Subtype /Image')).length
    const url = 'https://firebasestorage.googleapis.com/v0/b/x/o/logo.png'
    assert.equal(await pictures(data), 0)
    assert.ok((await pictures({ ...data, companyLogoURL: url })) >= 1)
    const long = 'The Electrical And Mechanical Contracting Company Of Greater London And Of Kent And Of Essex Limited'
    assert.ok((await words({ ...data, companyLogoURL: url, organizationName: long })).includes(long))
  } finally {
    globalThis.fetch = realFetch
  }
  // Half an emoji (a text cut in the middle of one) prints nothing, and the app's own minus sign is a plain one.
  const cut = await words({ ...data, organizationName: 'Raccord \ud83d', priceWorkRows: [{ ...row, person: 'Sam \udc77 Lee', details: '6.5h × 2 − 0.5h break = 12.5h' }] })
  assert.ok(cut.join(' ').includes('Sam  Lee') && cut.join(' ').includes('6.5h × 2 - 0.5h break = 12.5h'), cut.join(' | '))
})

test('weekly report HTML escapes price work and expenses; spreadsheet prefixes formulas', () => {
  const data: WeeklyReportData = {
    organizationName: 'Raccord MEP',
    reportPeriod: {
      start: new Date('2026-09-14T00:00:00Z'),
      end: new Date('2026-09-20T00:00:00Z'),
      label: '14–20 Sep 2026',
    },
    invoicingPeriodLabel: 'Sep 2026',
    generatedAt: new Date('2026-09-21T12:00:00Z'),
    warnings: [],
    projectGroups: [],
    allProjectWorkTotal: 0,
    subContractorRows: [],
    subContractorTotal: 0,
    annualLeaveRows: [],
    annualLeaveTotal: 0,
    managerScheduleRows: [],
    managerScheduleTotal: 0,
    priceWorkRows: [
      {
        person: '<script>Ada</script>',
        title: 'Extra',
        jobNumber: 'C1',
        date: '14 Sep',
        details: '=1+1',
        amount: 10,
      },
    ],
    priceWorkTotal: 10,
    expenseRows: [
      {
        person: 'Bob',
        title: 'Van',
        jobNumber: 'C1',
        date: '14 Sep',
        details: '<img src=x>',
        amount: 5,
      },
    ],
    expenseTotal: 5,
    paySummary: [],
    grandTotal: 0,
    payeOvertimeRows: [{ person: '<b>Ada</b>', jobNumber: 'J-1', jobName: 'Job', overtimeHours: 2, label: 'Ada · J-1 · 2h' }],
    payeOvertimeTotal: 2,
  }
  const html = buildWeeklyReportHtml(data)
  assert.doesNotMatch(html, /<script>Ada/)
  assert.match(html, /&lt;script&gt;Ada&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x&gt;/)
  assert.match(html, /PAYE overtime/)
  assert.match(html, /&lt;b&gt;Ada&lt;\/b&gt;/)
  const xml = buildWeeklyReportSpreadsheetXml(data)
  assert.match(xml, /'=1\+1/)
})
