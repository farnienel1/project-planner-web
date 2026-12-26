import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { afterEach, beforeEach } from 'node:test'
import { inflateSync } from 'node:zlib'
import { PDFDocument, PDFRawStream } from 'pdf-lib'
import { buildToolboxTalkPdf } from '@/lib/healthSafety/toolboxTalkPdf'
import { buildOvertimeReportPdf } from '@/lib/overtime/overtimeReportPdf'
import { buildPersonalSiteAuditPdf } from '@/lib/payeClaims/payeClaimReportPdf'
import { multipliedHoursText } from '@/lib/canonical'
import { PDF_LOAD_FAILED_MESSAGE } from '@/lib/pdf/loadExportModule'
import { figuresLeftToRight } from '@/lib/pdf/pdfLetters'
import { buildTimesheetInvoicePdf, buildTimesheetInvoicePdfAllLetters, type InvoicePdfContext } from '@/lib/timesheets/invoicePdf'

/** The website's own files, as the browser fetches them; `asked` lists what was fetched. */
const realFetch = globalThis.fetch
let asked: string[] = []
beforeEach(() => {
  asked = []
  globalThis.fetch = (async (path: string) => {
    asked.push(path)
    return new Response(readFileSync(`public${path}`))
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

/** The words a reader finds in the PDF: each font's own table says which letter a drawn code is. */
async function words(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  const streams = doc.context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream ? [object] : []))
  const plain = streams.map((stream) => {
    try {
      return inflateSync(stream.contents).toString('latin1')
    } catch {
      return Buffer.from(stream.contents).toString('latin1')
    }
  })
  const letters = new Map<string, string>()
  for (const table of plain.filter((text) => text.includes('beginbfchar')))
    for (const [, code, letter] of table.matchAll(/<([0-9A-F]{4})> <([0-9A-F]{4})>/g)) letters.set(code, String.fromCharCode(parseInt(letter, 16)))
  return plain
    .flatMap((text) => [...text.matchAll(/(?:<([0-9A-F]+)>|\((.*)\)) Tj/g)])
    .map(([, hex, text]) => (hex === undefined ? text : letters.size > 0 ? hex.replace(/.{4}/g, (code) => letters.get(code) ?? '□') : Buffer.from(hex, 'hex').toString('latin1')))
    .join(' | ')
}

const sheet = (name: string, organizationName: string): InvoicePdfContext => ({
  organizationName,
  subject: { id: 'x', name } as InvoicePdfContext['subject'],
  weekStart: new Date('2026-06-01T00:00:00Z'),
  weekEnd: new Date('2026-06-15T00:00:00Z'),
  amount: 180,
  timeZone: 'Europe/London',
  currencyCode: 'GBP',
  generatedAt: new Date('2026-06-20T10:00:00Z'),
  lines: [{ date: 'Tue 2 Jun', jobNumber: 'C1', projectName: 'Mill Lane', description: 'Full day', details: '1 day × £180.00/day', amount: 180 }],
})
const talk = (firstName: string) =>
  buildToolboxTalkPdf({
    talk: { id: 'T1', title: 'Ladders', keyPoints: ['Check it.'] } as never,
    signatures: [{ id: 's1', userId: 'u1', status: 'pending' }] as never,
    users: [{ id: 'u1', firstName, surname: '' }] as never,
    timeZone: 'Europe/London',
  })

test('an ordinary PDF asks for no font and stays small; the timesheet is byte for byte as it was', async () => {
  assert.ok((await talk('Zoë Müller')).length < 5_000)
  const ordinary = sheet('Zoë Müller', 'Raccord & Sons – €')
  assert.deepEqual(await buildTimesheetInvoicePdfAllLetters(ordinary), buildTimesheetInvoicePdf(ordinary))
  assert.deepEqual(asked, [])
})

test('fonts that do not come are given up and asked for again: a request without an answer is stopped, and nothing bad is reused', async (t) => {
  const options: RequestInit[] = []
  let answer: () => Promise<Response> = () => new Promise(() => {})
  globalThis.fetch = (async (_path: string, init: RequestInit) => {
    options.push(init)
    return answer()
  }) as typeof fetch
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const waiting = talk('Иван Петров')
  while (options.length < 2) await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(5000)
  assert.ok((await waiting).length > 0, 'the PDF is made without them')
  assert.deepEqual(options.map((init) => [init.cache, init.signal?.aborted]), [['default', true], ['default', true]])
  t.mock.timers.reset()
  answer = async () => new Response('<!doctype html>')
  assert.ok((await talk('Иван Петров')).length > 0)
  assert.deepEqual(options.slice(2).map((init) => init.cache), ['reload', 'reload'])
})

test('a name in another alphabet is printed as it is spelled, in our own font, fetched once', async () => {
  for (const name of ['Иван Петров', 'Γιώργος Παπάς', 'Łukasz Żółć', 'Ștefan Ionuț', 'Nguyễn Thị Ánh']) {
    const sent = await talk(name)
    assert.ok((await words(sent)).includes(name), name)
    assert.ok(sent.length < 200_000, `${sent.length}`)
    const paid = await words(await buildTimesheetInvoicePdfAllLetters(sheet(name, 'Żółw & Компания')))
    for (const text of [name, 'Żółw & Компания', '£180.00', 'Total timesheet amount']) assert.ok(paid.replaceAll('\xa3', '£').includes(text), `${name}: ${text}`)
  }
  const overtime = { userName: 'Łukasz Żółć', companyName: 'Компания', rangeStart: '2026-06-01', rangeEnd: '2026-06-30', lines: [], totals: {} }
  const report = await words(await buildOvertimeReportPdf(overtime as never, { timeZone: 'Europe/London' }))
  assert.ok(report.includes('Łukasz Żółć') && report.includes('Компания') && !report.includes('?'))
  assert.deepEqual(asked, ['/fonts/arimo-regular.ttf', '/fonts/arimo-bold.ttf'])
})

test('a personal site audit keeps é, line breaks and other alphabets', async () => {
  const audit = { id: 'A1', ownerUserId: 'u', jobNumber: 'J-1', jobName: 'Wall', type: 'General', customTitle: '', date: '2026-11-04', authorName: 'José', createdAtMs: null, items: [{ id: 'i', title: 'Crack', location: '', assignee: '', comments: 'one\ntwo', annotations: '' }] }
  const own = await words(await buildPersonalSiteAuditPdf(audit as never, { timeZone: 'Europe/London', readFile: async () => new Uint8Array() }))
  assert.ok(own.includes('José') && own.includes('one | two'), own)
  const other = await words(await buildPersonalSiteAuditPdf({ ...audit, authorName: 'Иван' } as never, { timeZone: 'Europe/London', readFile: async () => new Uint8Array() }))
  assert.ok(other.includes('Иван'))
})

test('half an emoji (a text cut in the middle of one) prints nothing: every PDF is made, with no font', async () => {
  const cut = 'Sam \ud83d Lee \udc77'
  const audit = { id: 'A1', ownerUserId: 'u', jobNumber: 'J-1', jobName: cut, type: 'General', customTitle: '', date: '2026-11-04', authorName: cut, createdAtMs: null, items: [{ id: 'i', title: cut, location: '', assignee: '', comments: cut, annotations: '' }] }
  const overtime = { userName: cut, companyName: cut, rangeStart: '2026-06-01', rangeEnd: '2026-06-30', lines: [], totals: {} }
  const made = [
    await talk(cut),
    await buildTimesheetInvoicePdfAllLetters(sheet(cut, cut)),
    await buildOvertimeReportPdf(overtime as never, { timeZone: 'Europe/London' }),
    await buildPersonalSiteAuditPdf(audit as never, { timeZone: 'Europe/London', readFile: async () => new Uint8Array() }),
  ]
  assert.deepEqual(asked, [])
  for (const pdf of made) {
    const printed = await words(pdf)
    assert.ok(/Sam {1,2}Lee/.test(printed) && !printed.includes('?'), printed)
  }
  assert.ok((await words(await talk('Łukasz \ud83d'))).includes('Łukasz'))
})

test("the app's own minus sign asks for no font: the break of an overtime line is printed with a dash", async () => {
  const text = multipliedHoursText({ clockHours: 6.5, multiplier: 2, breakHours: 0.5 })
  assert.ok(text.includes('−'), 'the rule keeps its own sign')
  const line = { bookingId: 'B1', dayKey: '2026-06-07', jobNumber: 'J-1', jobName: 'Mill Lane', start: '08:00', end: '14:30', clockHours: 6.5, multiplier: 2, breakHours: 0.5, overtimeHours: 12.5, text }
  const report = { userName: 'Pat Lee', companyName: 'Raccord', rangeStart: '2026-06-01', rangeEnd: '2026-06-30', lines: [line], totals: { overtimeHours: 12.5 } }
  const own = sheet('Pat Lee', 'Raccord')
  const paid = { ...own, lines: [{ ...own.lines![0], details: text }] }
  const printed = [await buildOvertimeReportPdf(report as never, { timeZone: 'Europe/London' }), await buildTimesheetInvoicePdfAllLetters(paid), buildTimesheetInvoicePdf(paid)]
  assert.deepEqual(asked, [])
  for (const pdf of printed) {
    const seen = (await words(pdf)).replaceAll('\x96', '–').replaceAll(' | ', ' ')
    assert.ok(seen.includes('6.5h × 2 – 0.5h break = 12.5h'), seen)
  }
})

test('figures after an Arabic or Hebrew word stay left to right in the picture the browser draws', () => {
  const mark = '\u200e'
  assert.equal(figuresLeftToRight('محمد علي 07:30-18:00'), `محمد علي${mark} 07:30-18:00`)
  assert.equal(figuresLeftToRight('משה: £66.18'), `משה${mark}: £66.18`)
  // A vowel sign stays on its letter; the second word has its own mark.
  assert.equal(figuresLeftToRight('محمدٌ 12, علي 7h'), `محمدٌ${mark} 12, علي${mark} 7h`)
  // After its own question mark, semicolon or a stretched letter; the sign stays with its word.
  for (const end of ['\u061f', '\u061b', '\u0640']) assert.equal(figuresLeftToRight(`علي${end} 07:30-18:00`), `علي${end}${mark} 07:30-18:00`)
  for (const same of ['محمد علي', '£66.18 محمد', 'محمد Smith 07:30', 'Иван 07:30-18:00', '👷 07:30']) assert.equal(figuresLeftToRight(same), same)
})

test('Generate timesheet says so when its PDF cannot be made, and the words go when the next one is', () => {
  const page = readFileSync('components/timesheets/TimesheetPeriodPage.tsx', 'utf8')
  const run = page.slice(page.indexOf('const runInvoiceGeneration = async'), page.indexOf('const canViewSubjectTaxIds'))
  const [, after] = run.split('await buildTimesheetInvoicePdfAllLetters({')
  assert.match(after, /^[^}]*\}\)\.catch\(\(\) => null\)\n/)
  const show = after.match(/setError\((\(shown\) => .*)\)\n\s+if \(!pdf\) return\n\s+setInvoiceHtml/)![1]
  const shown = (pdf: unknown, was: string | null) => new Function('pdf', 'PDF_LOAD_FAILED_MESSAGE', `return ${show}`)(pdf, PDF_LOAD_FAILED_MESSAGE)(was)
  assert.equal(shown(null, null), 'The PDF could not be made. Check your connection and try again.')
  assert.equal(shown({}, PDF_LOAD_FAILED_MESSAGE), null)
  assert.equal(shown({}, 'Not saved'), 'Not saved')
})

test('the fonts are ours: their licence is with them, each is small, and the browser keeps them for a week', () => {
  assert.match(readFileSync('netlify.toml', 'utf8'), /for = "\/fonts\/\*"\n {2}\[headers\.values\]\n {4}Cache-Control = "public, max-age=604800"/)
  assert.match(readFileSync('public/fonts/OFL.txt', 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/)
  for (const name of ['regular', 'bold']) assert.ok(readFileSync(`public/fonts/arimo-${name}.ttf`).length < 130_000)
})
