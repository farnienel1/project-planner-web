import assert from 'node:assert/strict'
import test from 'node:test'
import { InvoiceFamilyPdf } from './invoiceFamilyPdf'

async function drawnTitle(title: string, logoSize: [number, number] | null) {
  const w = await InvoiceFamilyPdf.create()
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
