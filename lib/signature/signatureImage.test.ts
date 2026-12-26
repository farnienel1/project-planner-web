import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { healthSafetySignatureImageSpec } from '@/lib/canonical'
import { hasSignatureInk, inkBox, inkPng, inkSteps, signaturePngSrc, stripPngDataUrl } from './signatureImage.ts'

test('stripPngDataUrl keeps raw iOS payloads and strips web data URLs', () => {
  assert.equal(stripPngDataUrl('abc123'), 'abc123')
  assert.equal(stripPngDataUrl('data:image/png;base64,abc123'), 'abc123')
})

test('signaturePngSrc prefixes raw PNG base64 for <img> and PDF', () => {
  assert.equal(signaturePngSrc(null), null)
  assert.equal(signaturePngSrc('  '), null)
  assert.equal(signaturePngSrc('iVBORw0KGgo'), 'data:image/png;base64,iVBORw0KGgo')
  assert.equal(signaturePngSrc('data:image/png;base64,iVBORw0KGgo'), 'data:image/png;base64,iVBORw0KGgo')
})

test('hasSignatureInk is true when typed-name or drawn PNG was saved', () => {
  assert.equal(hasSignatureInk(null), false)
  assert.equal(hasSignatureInk('iVBOR'), true)
})

/** RGBA pixels on a clear background, `strength` giving each pixel's ink. */
const drawing = (width: number, height: number, strength: (x: number, y: number) => number) => {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rgba.set([17, 24, 39, strength(x, y)], (y * width + x) * 4)
  return rgba
}

test('a signature is cut to its ink', () => {
  const box = inkBox(drawing(20, 10, (x, y) => (x >= 4 && x <= 9 && y >= 2 && y <= 3 ? 255 : 0)), 20, 10)
  assert.deepEqual(box, { x: 4, y: 2, width: 6, height: 2 })
  assert.equal(inkBox(drawing(20, 10, () => 0), 20, 10), null)
})

test('the ink is stored in the steps of the rulebook, clear and full kept', () => {
  assert.deepEqual([...inkSteps(drawing(6, 1, (x) => [0, 30, 85, 130, 200, 255][x]), 4)], [0, 0, 1, 2, 2, 3])
})

test('a wide busy signature is a PNG well inside the length the rulebook allows', async () => {
  const spec = healthSafetySignatureImageSpec()
  // Seven loops over the full size, a soft edge on both sides of the line.
  const strength = (x: number, y: number) => {
    const middle = 45 + 38 * Math.sin(x / 6.4)
    return Math.max(0, 255 - Math.abs(y - middle) * 60)
  }
  const rgba = drawing(spec.maxWidth, spec.maxHeight, strength)
  const png = inkPng(inkSteps(rgba, spec.levels), spec.maxWidth, spec.maxHeight, [17, 24, 39], spec.levels)
  assert.ok(png.length < spec.maxBase64Length, `${png.length}`)
  const picture = await (await PDFDocument.create()).embedPng(png)
  assert.deepEqual([picture.width, picture.height], [spec.maxWidth, spec.maxHeight])
})

test('the pixels of the PNG are the ink on a clear background', async () => {
  const { PNG } = await import('@pdf-lib/upng').then((module) => ({ PNG: (module as { default?: unknown }).default ?? module })) as { PNG: { decode(buffer: ArrayBuffer): unknown; toRGBA8(image: unknown): ArrayBuffer[] } }
  const bytes = Uint8Array.from(Buffer.from(inkPng(Uint8Array.from([0, 1, 2, 3]), 2, 2, [17, 24, 39], 4), 'base64'))
  const rgba = [...new Uint8Array(PNG.toRGBA8(PNG.decode(bytes.buffer as ArrayBuffer))[0])]
  assert.deepEqual([rgba[3], rgba[7], rgba[11], rgba[15]], [0, 85, 170, 255])
  assert.deepEqual(rgba.slice(12, 15), [17, 24, 39])
})

test('the box a talk is signed in draws on a clear canvas, and a timesheet keeps its own box', () => {
  const pad = readFileSync(new URL('../../components/signature/SignaturePad.tsx', import.meta.url), 'utf8')
  assert.ok(pad.includes('onChange(signaturePng(canvas, INK))'))
  assert.ok(!pad.includes('fillRect('))
  const timesheet = readFileSync(new URL('../../components/timesheets/TimesheetPeriodPage.tsx', import.meta.url), 'utf8')
  assert.ok(timesheet.includes("from '@/components/timesheets/SignaturePad'"))
})
