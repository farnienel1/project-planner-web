import assert from 'node:assert/strict'
import test from 'node:test'
import type { PDFFont } from 'pdf-lib'
import { InvoiceFamilyPdf } from './invoiceFamilyPdf'

async function drawnTitle(title: string, logoSize: [number, number] | null) {
  const w = await InvoiceFamilyPdf.create({ words: '' })
  let logo = null
  if (logoSize) {
    // A 1 × 1 PNG reporting the logo's size (only its size matters to the layout).
    logo = await w.pdf.embedPng(
      Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
    )
    Object.defineProperty(logo, 'width', { value: logoSize[0] })
    Object.defineProperty(logo, 'height', { value: logoSize[1] })
  }
  const texts: string[] = []
  const original = w.page.drawText.bind(w.page)
  w.page.drawText = ((text: string, options: never) => {
    texts.push(text)
    return original(text, options)
  }) as typeof w.page.drawText
  w.titleBlock({ eyebrow: 'Photo 1', title, titleSize: 22, brand: false, logo, companyName: 'Raccord MEP Building Services', meta: [['Date', '7 Dec'], ['Amount', '£10.00']], columns: 2 })
  return texts
}

test('evidence page title: wraps beside the brand row instead of being cut short (review of #527)', async () => {
  for (const logo of [[800, 160], [240, 420], null] as const) {
    const texts = await drawnTitle('Install containment level 3 east', logo as [number, number] | null)
    const title = texts.filter((text) => /Install|containment|east/.test(text))
    assert.equal(title.join(' '), 'Install containment level 3 east', `logo ${logo}: every word of the title is drawn`)
    assert.ok(!title.some((text) => text.endsWith('…')), `logo ${logo}: not cut`)
  }
})

type Drawn = { text: string; x: number; top: number; size: number; right: number }

async function writer(currencyCode: string | null = null) {
  const w = await InvoiceFamilyPdf.create({ currencyCode, words: '' })
  const drawn: Drawn[] = []
  const original = w.page.drawText.bind(w.page)
  w.page.drawText = ((text: string, options: { x: number; y: number; size: number; font: PDFFont }) => {
    drawn.push({ text, x: options.x, top: 842 - options.y, size: options.size, right: options.x + options.font.widthOfTextAtSize(text, options.size) })
    return original(text, options)
  }) as typeof w.page.drawText
  return { w, drawn }
}

test('P597: values under a label are whole: two lines, then smaller, and the next row of labels moves down', async () => {
  const { w, drawn } = await writer()
  const generated = '24 Nov 2026, 16:00 by Alexandria Montgomery-Featherstonehaugh'
  w.titleBlock({ title: 'Price work report', meta: [['Company', 'Montgomery Mechanical and Electrical Building Services Limited'], ['Name', 'Sam'], ['Generated', generated], ['Period', 'Mon 26 Oct – Wed 25 Nov']] })
  assert.deepEqual(drawn.filter((entry) => entry.text.includes('…')).map((entry) => entry.text), [])
  const left = drawn.filter((entry) => entry.x === 28)
  assert.ok(left.map((entry) => entry.text).join(' ').includes(generated))
  const label = left.find((entry) => entry.text === 'GENERATED')!
  const above = left[left.indexOf(label) - 1]
  assert.equal(above.text, 'Building Services Limited')
  assert.ok(label.top - label.size > above.top, 'the label starts under the wrapped company name')
})

test('P597: an evidence page prints the dates, job number, amount and approver whole in four columns', async () => {
  const { w, drawn } = await writer('CAD')
  const values = ['Wed 4 Nov – Mon 9 Nov', 'C123-PHASE-2-BLOCK-B-LEVEL-14', 'CA$1,000,000.00', 'Alexandria Montgomery-Featherstonehaugh Wolfeschlegelstein']
  w.titleBlock({ title: 'Item', titleSize: 22, brand: false, meta: [['Date', values[0]], ['Job number', values[1]], ['Amount', values[2]], ['Approved by', values[3]]], columns: 4 })
  const step = (539 - 42) / 4 + 14
  values.forEach((value, index) => {
    const column = drawn.filter((entry) => Math.abs(entry.x - (28 + index * step)) < 0.01 && entry.text !== 'Item').slice(1)
    assert.equal(column.map((entry) => entry.text).join('').replace(/ /g, ''), value.replace(/ /g, ''))
    assert.ok(column.every((entry) => entry.size >= 9 && entry.right <= entry.x + step - 14 + 0.01), value)
  })
  assert.equal(drawn.filter((entry) => entry.text === 'CA$1,000,000.00').length, 1, 'money is never split')
})

test('P597: a figure wider than its column or the total box is drawn smaller, whole; one that fits is unchanged', async () => {
  const { w, drawn } = await writer('CAD')
  const columns = [{ title: 'Job number', width: 80 }, { title: 'Amount', width: 90, align: 'right' as const }]
  w.row(columns, [{ text: 'C123-PHASE-2-BLOCK-B', size: 10 }, { text: 'CA$1,000,000.00', bold: true }], () => undefined)
  w.row(columns, [{ text: 'J-1', size: 10 }, { text: 'CA$1,234.56', bold: true }], () => undefined)
  w.totalBox('Total', `CA$${'9'.repeat(40)}`)
  assert.deepEqual(drawn.filter((entry) => entry.text.includes('…')).map((entry) => entry.text), [])
  const wide = drawn.find((entry) => entry.text === 'CA$1,000,000.00')!
  assert.ok(wide.size < 10.5 && wide.size > 8 && wide.right <= 28 + 80 + 90 - 8 + 0.01)
  assert.equal(drawn.find((entry) => entry.text === 'CA$1,234.56')!.size, 10.5)
  assert.equal(drawn.filter((entry) => entry.x === 36 && entry.size === 10).slice(0, -1).map((entry) => entry.text).join(''), 'C123-PHASE-2-BLOCK-B')
  assert.ok(drawn.at(-1)!.text.endsWith('9') && drawn.at(-1)!.right <= 567 - 14 + 0.01)
})
