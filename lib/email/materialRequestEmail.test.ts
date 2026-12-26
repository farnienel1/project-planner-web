import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  buildMaterialRequestEmail,
  buildPlainTextEmail,
  orderSubject,
  quoteSubject,
} from './materialRequestEmail.ts'

const context = {
  supplierName: 'Alex Smith',
  userName: 'Farnie',
  userEmail: 'farnie@example.com',
  userPhone: '07700 900123',
  userCompany: 'Acme Electrical',
  jobNumber: 'P-104',
  siteName: 'City Hall',
  deliveryAddress: '1 High Street, London',
  materials: [
    {
      material: '2.5mm T&E',
      quantity: 2,
      unit: 'Drum',
      brand: 'Prysmian',
      productCode: 'TE25',
      notes: 'Blue sheath',
    },
  ],
  sentAt: new Date('2026-09-20T10:00:00'),
}

test('quote and order subjects match iOS wording', () => {
  assert.equal(quoteSubject('P-104', 'Acme Electrical'), 'Quote request — P-104 — Acme Electrical')
  assert.equal(
    orderSubject('P-104', 'Acme Electrical'),
    'Material order request — P-104 — Acme Electrical'
  )
})

test('plain-text quote includes site, custom notes, and greeting name', () => {
  const body = buildPlainTextEmail({ ...context, supplierName: 'Alex Smith' }, true)
  assert.match(body, /Hi Alex Smith,/)
  assert.match(body, /Can I get a quote for the items below\?/)
  assert.match(body, /Site: City Hall/)
  assert.match(body, /Site address: 1 High Street, London/)
  // Rulebook 1.48.0 §28 `materialLineText`: an older line with only the old unit reads "2no drums".
  assert.match(body, /2\.5mm T&E — qty 2no drums/)
  assert.match(body, /Brand: Prysmian; Code: TE25; Details: Blue sheath/)
  assert.match(body, /this is only a quote request/)
  assert.match(body, /My number is 07700 900123/)
})

test('HTML email greets the first name and lists manufacturer', () => {
  const { html, subject } = buildMaterialRequestEmail({
    context,
    isQuote: true,
    sendAsPlainText: false,
    contactName: 'Alex Smith',
  })
  assert.equal(subject, 'Quote request — P-104 — Acme Electrical')
  assert.match(html, /Hi Alex,/)
  assert.match(html, /Manufacturer: <span[^>]*>Prysmian/)
  assert.match(html, /Part: <span[^>]*>TE25/)
  assert.match(html, /Blue sheath/)
  assert.match(html, />2no drums</)
})

test('rulebook 1.48.0: the email prints the trade-style quantity and no separate Length detail', () => {
  const materials = [
    { material: 'Arctic Flex', quantity: 2, unit: 'Drum', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm' },
    { material: 'Flex', quantity: 100, unit: 'Length', lengthDisplay: '1 m' },
    { material: 'Trunking', quantity: 10, unit: 'Length', orderUnit: 'Length', contentAmount: 3, contentMeasure: 'm' },
    { material: 'Socket', quantity: 4, unit: 'Number' },
  ]
  const plain = buildPlainTextEmail({ ...context, materials }, false)
  assert.match(plain, /1\. Arctic Flex — qty 2no 50m drums/)
  assert.match(plain, /2\. Flex — qty 100m/)
  assert.match(plain, /3\. Trunking — qty 10no 3m lengths/)
  assert.match(plain, /4\. Socket — qty 4no/)
  assert.doesNotMatch(plain, /Length:/)
  const { html } = buildMaterialRequestEmail({ context: { ...context, materials }, isQuote: true, sendAsPlainText: false, contactName: 'A' })
  assert.match(html, />2no 50m drums</)
  assert.match(html, />100m</)
  assert.doesNotMatch(html, /Length:/)
})

test('order emails include the required delivery; quotes never do', () => {
  const order = buildMaterialRequestEmail({
    context: { ...context, deliveryRequiredLabel: 'Monday 12 October at 08:00' },
    isQuote: false,
    sendAsPlainText: false,
    contactName: 'Alex Smith',
  })
  assert.match(order.html, /Required delivery/)
  assert.match(order.html, /Monday 12 October at 08:00/)

  const quote = buildMaterialRequestEmail({
    context: { ...context, deliveryRequiredLabel: 'Monday 12 October at 08:00' },
    isQuote: true,
    sendAsPlainText: false,
    contactName: 'Alex Smith',
  })
  assert.doesNotMatch(quote.html, /Required delivery/)
  assert.doesNotMatch(quote.html, /Monday 12 October at 08:00/)

  const plainOrder = buildPlainTextEmail(
    { ...context, deliveryRequiredLabel: 'Monday 12 October at 08:00' },
    false
  )
  assert.match(plainOrder, /Required delivery: Monday 12 October at 08:00/)
  assert.doesNotMatch(buildPlainTextEmail({ ...context, deliveryRequiredLabel: 'Monday 12 October at 08:00' }, true), /Required delivery/)
})

test('plain-text option wraps the list in a pre block', () => {
  const { html } = buildMaterialRequestEmail({
    context,
    isQuote: false,
    sendAsPlainText: true,
    contactName: 'Alex Smith',
  })
  assert.match(html, /<pre /)
  assert.match(html, /Hi Alex Smith,/)
  assert.match(html, /Please can I place an order/)
  assert.doesNotMatch(html, /Manufacturer:/)
})

test('rulebook 1.58.0: a blank or legacy "Custom" brand reads "Manufacturer: N/A" and the plain text has no Brand line', () => {
  for (const brand of ['', 'Custom', ' custom ', undefined]) {
    const ctx = { ...context, materials: [{ ...context.materials[0], brand }] }
    const { html } = buildMaterialRequestEmail({ context: ctx, isQuote: true, sendAsPlainText: false, contactName: 'Alex Smith' })
    assert.match(html, /Manufacturer: <span[^>]*>N\/A</)
    assert.doesNotMatch(html, /Custom/)
    const body = buildPlainTextEmail(ctx, true)
    assert.doesNotMatch(body, /Brand:/)
    assert.doesNotMatch(body, /Custom/)
    assert.match(body, /Code: TE25; Details: Blue sheath/)
  }
})

test('§28: the "Sent" time and every delivery time are in the company’s time zone, never always London’s or the server’s', () => {
  const sent = (timeZone: string) =>
    /Sent ([^<]*?) via/.exec(buildMaterialRequestEmail({ context: { ...context, sentAt: new Date('2026-07-01T23:30:00Z'), timeZone }, isQuote: false, sendAsPlainText: false, contactName: 'Alex' }).html)?.[1]
  assert.equal(sent('Europe/London'), 'Thursday, 2 July 2026 at 00:30')
  assert.equal(sent('America/New_York'), 'Wednesday, 1 July 2026 at 19:30')
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  for (const path of ['components/projects/materials/MaterialsSendListSheet.tsx', 'components/projects/features/ProjectMaterialsSection.tsx', 'app/api/materials/send-request-email/route.ts']) {
    const code = read(path)
    assert.doesNotMatch(code, /CANONICAL_TIME_ZONE/, path)
    const calls = [...code.matchAll(/(?:defaultMaterialDeliveryRequiredAt|formatMaterialDeliveryRequired|materialDeliveryInstant|clockMinutesFromDeliveryInstant)\(.*/g)].map((match) => match[0])
    assert.ok(calls.length > 0, path)
    for (const call of calls) assert.match(call, /timeZone\)/, `${path}: ${call}`)
  }
  assert.match(read('components/projects/materials/MaterialsSendListSheet.tsx'), /countryCode,\s*timeZone,\s*materials: selectedMaterials/)
})
