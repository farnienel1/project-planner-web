import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import * as XLSX from 'xlsx'
import { buildWeeklyReportHtml, buildWeeklyReportXlsx, weeklyReportWorkbook } from './weeklyReportGenerator.ts'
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
  const words = JSON.stringify(weeklyReportWorkbook(data))
  for (const word of ['WEEKLY REPORT', 'Warnings Summary', 'Project Breakdown', 'Sub Contractors', '"People"', 'Jane Smith', 'Pay Summary', '"Dates"']) assert.ok(words.includes(word), word)
  // The Q2 check lines, coloured by what they say.
  const checks = weeklyReportWorkbook(data)[0].rows.filter((row) => row.style === 'check').flatMap((row) => row.cells.filter((cell) => typeof cell === 'object' && 'text' in cell))
  assert.deepEqual(checks, [
    { text: 'Timesheet: Signed · Timesheet £400.00 ✓', tone: 'good' },
    { text: 'Timesheet: Signed · Timesheet £150.00 · report £180.00', tone: 'warn' },
  ])
  const html = buildWeeklyReportHtml(data)
  assert.match(html, /<tr class="warn">.*Timesheet £150\.00 · report £180\.00/)
  // Rulebook 1.29.0 §7: the PAYE overtime section (hours only).
  for (const word of ['PAYE overtime', 'Sam Paye', '1.5h']) assert.ok(words.includes(word), word)
  const first = weeklyReportWorkbook(data)[0].rows.map((row) => row.cells[0])
  assert.ok(first.indexOf('Alice total') >= 0 && first.lastIndexOf('Bob') > first.indexOf('Alice total'))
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
  // Excel: the same order, one empty row after each person (under the timesheet line, where there is one).
  const rows = weeklyReportWorkbook(data)[0].rows
  const at = (text: string) => rows.findIndex((row) => row.cells[0] === text)
  const under = (person: string) => rows.slice(at(`${person} total`) + 1).findIndex((row) => row.style === 'blank')
  assert.deepEqual(['Alice', 'Bob', 'Cara'].map(under), [1, 0, 1])
  assert.ok(at('Grand Total') > at('Cara total'))
  // HTML and PDF draw the blank as a gap.
  assert.equal((buildWeeklyReportHtml(data).match(/<tr class="gap">/g) ?? []).length, 3)
})

test('Excel (.xlsx): totals bold, numbers Excel can add up, no text read as a formula', async () => {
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
  const bytes = new Uint8Array(await buildWeeklyReportXlsx({ ...data, organizationName: '=1+1 & <Sons>' }))
  const parts = unzipSync(bytes)
  const styles = strFromU8(parts['xl/styles.xml'])
  const fonts = styles.match(/<font>.*?<\/font>/g) ?? []
  const fills = styles.match(/<fill>.*?<\/fill>/g) ?? []
  const xfs = (styles.split('<cellXfs')[1] ?? '').match(/<xf [^>]*>/g) ?? []
  const look = (style: string) => {
    const of = (name: string) => Number(new RegExp(`${name}="(\\d+)"`).exec(xfs[Number(style)])?.[1])
    return { bold: fonts[of('fontId')].includes('<b/>'), filled: fills[of('fillId')].includes('solid') }
  }
  // Read from the sheet itself: every cell of a total row is bold and coloured, no cell of a plain row is.
  const sheet = strFromU8(parts['xl/worksheets/sheet1.xml'])
  const rows = (sheet.match(/<row [^>]*>.*?<\/row>/g) ?? []).map((row) => ({
    first: /<t [^>]*>([^<]*)<\/t>/.exec(row)?.[1] ?? '',
    looks: [...row.matchAll(/<c [^>]*s="(\d+)"/g)].map((cell) => look(cell[1])),
  }))
  for (const name of ['Alice total', 'Bob total', 'Sub Contractor total', 'All Project Work', 'Grand Total']) {
    const found = rows.filter((row) => row.first === name)
    assert.equal(found.length, 1, name)
    assert.equal(found[0].looks.length, 9, name)
    assert.ok(found[0].looks.every((cell) => cell.bold && cell.filled), name)
  }
  for (const row of rows.filter((entry) => ['Alice', 'Bob', 'Lowndes'].includes(entry.first))) assert.ok(row.looks.every((cell) => !cell.bold && !cell.filled), row.first)
  // Excel and SheetJS open it: two sheets, money and days as numbers in the company's currency.
  const book = XLSX.read(bytes, { type: 'array', cellNF: true, cellFormula: true })
  assert.deepEqual(book.SheetNames, ['Weekly Report', 'Warnings'])
  const cells = book.Sheets['Weekly Report']
  const grid = XLSX.utils.sheet_to_json<unknown[]>(cells, { header: 1, blankrows: false })
  assert.equal(grid.find((row) => row[0] === 'Alice total')?.[8], 400)
  assert.equal(grid.find((row) => row[0] === 'Grand Total')?.[8], 580)
  assert.equal(grid.find((row) => row[0] === 'Sub Contractor total')?.[6], 1)
  assert.ok(Object.values(cells).some((cell) => cell?.v === 580 && cell.t === 'n' && cell.w === '£580.00'))
  assert.equal(cells.A1.v, "'=1+1 & <Sons>")
  assert.ok(Object.values(cells).every((cell) => !cell?.f), 'no formula')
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
  assert.ok(JSON.stringify(weeklyReportWorkbook(data)).includes("'=1+1"))
})
