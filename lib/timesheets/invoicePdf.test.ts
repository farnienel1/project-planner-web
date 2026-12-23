import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTimesheetInvoicePdf, pdfTextWidth, timesheetInvoicePdfFileName } from './invoicePdf.ts'

function latin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes)
}

test('invoice PDF is a real PDF 1.4 document with iOS title block fields', () => {
  const pdf = buildTimesheetInvoicePdf({
    organizationName: 'Acme Fit-out',
    subject: { key: 'u1', name: 'Ada Booked', kind: 'operative' },
    weekStart: new Date('2026-09-16T00:00:00Z'),
    weekEnd: new Date('2026-09-30T00:00:00Z'),
    amount: 200,
    vatNumber: 'GB123',
    utrNumber: 'UTR9',
    timeZone: 'Europe/London',
    generatedAt: new Date('2026-09-21T08:30:00Z'),
    notes: ['Rate updated to £220.00 from Wed 16 Sep.'],
    lines: [
      {
        date: 'Wed 16 Sep',
        jobNumber: 'J-1',
        projectName: 'Site One',
        details: '08:00-17:00 · 8h · £200.00/day',
        description: 'J-1 Site One',
        amount: 200,
      },
    ],
  })
  const text = latin1(pdf)
  assert.equal(String.fromCharCode(pdf[0], pdf[1], pdf[2], pdf[3], pdf[4]), '%PDF-')
  assert.match(text, /%PDF-1.4/)
  assert.match(text, /%%EOF/)
  assert.match(text, /Timesheet/)
  assert.match(text, /Project Planner/)
  assert.match(text, /Acme Fit-out/)
  assert.match(text, /Date \/ Project/)
  assert.match(text, /J-1/)
  assert.match(text, /Site One/)
  assert.match(text, /Rate change notes/)
  assert.match(text, /Total timesheet amount/)
  assert.ok(text.includes(String.fromCharCode(0xa3)), 'WinAnsi pound sign is encoded as 0xA3')
})

test('timesheetInvoicePdfFileName uses Timesheet-Name-timestamp.pdf', () => {
  assert.equal(
    timesheetInvoicePdfFileName('Ada Booked', new Date(1_758_384_000_000)),
    'Timesheet-Ada_Booked-1758384000.pdf'
  )
})

test('review of #363: a row taller than a page continues on the next page; every text line stays on a page', () => {
  const details = Array.from({ length: 120 }, (_, i) => `part${i} 07:00–16:00 · 1.00 day × £225.00/day = £225.00`).join(' ')
  const pdf = buildTimesheetInvoicePdf({
    organizationName: 'Acme',
    subject: { key: 'u1', name: 'Ada', kind: 'operative' },
    weekStart: new Date('2026-11-01T00:00:00Z'),
    weekEnd: new Date('2026-11-15T00:00:00Z'),
    amount: 225,
    timeZone: 'Europe/London',
    generatedAt: new Date('2026-11-17T08:30:00Z'),
    lines: [{ date: 'Tue 10 Nov', jobNumber: 'C646', projectName: '1 Carnaby Street', details, description: '', amount: 225 }],
  })
  const text = latin1(pdf)
  assert.ok((text.match(/\/Type \/Page\b/g) ?? []).length >= 2, 'more than one page')
  assert.match(text, /part119 /)
  assert.match(text, /\(\\\(cont\.\\\)\) Tj/)
  assert.ok((text.match(/\(Tue 10 Nov\) Tj/g) ?? []).length >= 2, 'the date repeats on the next page')
  // No text is placed below the page's bottom margin (y below 40 points from the bottom).
  for (const [, y] of text.matchAll(/ ([\d.]+) Td \(/g)) assert.ok(Number(y) >= 30, `text at y=${y}`)
})

/** Every drawn text with its font size, place and width, read back from the page streams. */
function drawnTexts(pdf: Uint8Array): { value: string; size: number; x: number; y: number; right: number }[] {
  const WIN: Record<string, string> = { '\x80': '€', '\x85': '…', '\x96': '–', '\x97': '—', '\x95': '•' }
  return [...latin1Raw(pdf).matchAll(/BT \/(F\d) ([\d.]+) Tf ([\d.]+) ([\d.-]+) Td \(((?:\\.|[^\\)])*)\) Tj ET/g)].map((match) => {
    const value = match[5].replace(/\\(.)/g, '$1').replace(/[\x80-\x9f]/g, (char) => WIN[char] ?? char)
    const size = Number(match[2])
    const x = Number(match[3])
    return { value, size, x, y: Number(match[4]), right: x + pdfTextWidth(value, size, match[1] === 'F2') }
  })
}

function latin1Raw(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += String.fromCharCode(byte)
  return out
}

function moneyPdf(currencyCode: string, amount: number, extra: Partial<Parameters<typeof buildTimesheetInvoicePdf>[0]> = {}) {
  return drawnTexts(
    buildTimesheetInvoicePdf({
      organizationName: 'Acme Fit-out',
      subject: { key: 'u1', name: 'Ada Booked', kind: 'operative' },
      weekStart: new Date('2026-09-16T00:00:00Z'),
      weekEnd: new Date('2026-09-30T00:00:00Z'),
      amount,
      currencyCode,
      timeZone: 'Europe/London',
      generatedAt: new Date('2026-09-21T08:30:00Z'),
      lines: [
        {
          date: 'Wed 16 Sept',
          jobNumber: 'J-1',
          projectName: 'A project name long enough to fill the whole details column and wrap onto a second line of the row',
          details: '1.00 day',
          description: 'J-1',
          amount,
        },
      ],
      ...extra,
    })
  )
}

test('P597: money on the timesheet PDF is never cut off, and never runs into the details or out of its box', () => {
  const PAGE_RIGHT = 595 - 28
  for (const code of ['GBP', 'EUR', 'USD', 'CAD', 'AUD', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'AED']) {
    for (const amount of [0.5, 225, 1234.56, 12345.67, 123456.78, 1234567.89]) {
      const texts = moneyPdf(code, amount)
      assert.deepEqual(texts.filter((text) => text.value.includes('…')).map((text) => text.value), [], `${code} ${amount}`)
      const figure = amount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      const money = texts.filter((text) => text.value.includes(figure))
      assert.equal(money.length, 2, `${code} ${amount}: the row and the total`)
      const [row, total] = money
      assert.ok(row.right <= PAGE_RIGHT - 8 + 0.1, `${code} ${amount}: row ends inside the table`)
      assert.ok(total.right <= PAGE_RIGHT - 16 + 0.1, `${code} ${amount}: total ends inside its box`)
      const details = texts.filter((text) => text.x === 28 + 84)
      assert.ok(details.length >= 2)
      assert.ok(details.every((text) => text.right < row.x), `${code} ${amount}: the details end before the amount`)
      const label = texts.find((text) => text.value === 'Total timesheet amount')
      assert.ok(label && label.right < total.x, `${code} ${amount}: the label ends before the total`)
    }
  }
})

test('P597: an amount that fits keeps its size and place; a wider one is drawn smaller only when it must be', () => {
  const pounds = moneyPdf('GBP', 225).filter((text) => text.value === '£225.00')
  assert.deepEqual(pounds.map((text) => [text.size, text.x]), [[11.5, 503], [14, 477]])
  const [dollars, dollarTotal] = moneyPdf('CAD', 12345.67).filter((text) => text.value.includes('12,345.67'))
  assert.deepEqual([dollars.size, dollarTotal.size], [11.5, 14])
  const [widest] = moneyPdf('CAD', 1234567.89).filter((text) => text.value.includes('1,234,567.89'))
  assert.ok(widest.size >= 8 && widest.size < 11.5, `row ${widest.size}`)
})

test('P597: a long value under a label takes a second line, and long notes wrap; no word is lost', () => {
  const note = `Rate updated to CA$1,220.00/day from Wed 16 Sept. ${'Signed by the person and the line manager, then exported. '.repeat(6)}`.trim()
  const name = 'Alexandria Montgomery-Featherstonehaugh Wolfeschlegelsteinhausenbergerdorff'
  const texts = moneyPdf('CAD', 1234.56, {
    subject: { key: 'u1', name, kind: 'operative' },
    revisionNote: 'REV 12 · +CA$12,344.12 from the previous version',
    invoiceNumber: 'TS-1761955200-6A9632-REV12',
    notes: [note, 'Short note.'],
  })
  assert.deepEqual(texts.filter((text) => text.value.includes('…')).map((text) => text.value), [])
  const all = texts.map((text) => text.value).join(' ')
  for (const whole of [name, 'REV 12 · +CA$12,344.12 from the previous version', `• ${note}`, '• Short note.']) assert.ok(all.includes(whole), whole)
  assert.ok(texts.every((text) => text.right <= 595 - 28 + 0.1), 'nothing runs past the right margin')
  const rows = texts.map((text) => `${text.x}|${text.y}`)
  assert.equal(new Set(rows).size, rows.length, 'no two texts are drawn on top of each other')
})

test('P597: a long job number is whole, on more lines, in a row tall enough for it; the next row starts below it', () => {
  const job = 'C123-PHASE-2-BLOCK-B-LEVEL-14-EAST-RISER'
  const line = { date: 'Wed 16 Sept', jobNumber: job, projectName: 'Site One', details: '1.00 day', description: job, amount: 225 }
  const texts = moneyPdf('GBP', 450, { lines: [line, { ...line, jobNumber: 'J-2', projectName: 'Site Two' }] })
  const column = texts.filter((text) => text.x === 38)
  const from = column.findIndex((text) => text.value === 'Wed 16 Sept')
  const next = column.findIndex((text, index) => index > from && text.value === 'Wed 16 Sept')
  const parts = column.slice(from + 1, next)
  assert.equal(parts.map((text) => text.value).join(''), job)
  assert.ok(parts.length > 1 && parts.every((text) => text.size === 9.5 && text.right <= 38 + 70 + 0.1))
  assert.ok(column[next].y + column[next].size < parts.at(-1)!.y, 'the next row starts under the last line')
})

test('P597: a row that ends just after a page break never touches the row under it', () => {
  let checked = 0
  for (let words = 960; words <= 1100; words += 8) {
    const line = { date: 'Wed 16 Sept', jobNumber: 'J-1', projectName: 'Site One', details: 'word '.repeat(words).trim(), description: 'J-1', amount: 225 }
    const texts = moneyPdf('GBP', 450, { lines: [line, { ...line, details: '1.00 day', projectName: 'Site Two' }] })
    const cont = texts.findIndex((text) => text.value === '(cont.)')
    if (cont < 0) continue
    const next = texts.slice(cont).find((text) => text.value === 'Wed 16 Sept')
    assert.ok(next && next.y + 8 < texts[cont].y, `${words} words: next row at ${next?.y}, "(cont.)" at ${texts[cont].y}`)
    checked += 1
  }
  assert.ok(checked > 5)
})
