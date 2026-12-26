import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { afterEach } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { pdfLetters } from '@/lib/pdf/pdfLetters'

const realFetch = globalThis.fetch
let asked = 0
afterEach(() => {
  globalThis.fetch = realFetch
  asked = 0
})
/** Each file asked for is answered with `answer`. */
const answerWith = (answer: (path: string) => Promise<Response>) => {
  globalThis.fetch = ((path: string) => {
    asked += 1
    return answer(path)
  }) as typeof fetch
}
/** The font a document with "Łukasz" in it is drawn in. */
async function fontOf(): Promise<string> {
  const pdf = await PDFDocument.create()
  const letters = await pdfLetters(pdf, ['Łukasz'])
  letters.draw(pdf.addPage(), 'Łukasz', { x: 10, y: 10, size: 10, color: [0, 0, 0] })
  await letters.finish()
  return (letters.regular.widthOfTextAtSize('Ł', 1000), Buffer.from(await pdf.save({ useObjectStreams: false })).toString('latin1')).match(/BaseFont \/(\w+)/)![1]
}

// One visit, in this order: no failure is kept, and the first good answer is.
test('fonts that do not come within five seconds are not waited for', async (t) => {
  answerWith(() => new Promise(() => undefined))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const made = fontOf()
  await Promise.resolve()
  t.mock.timers.tick(5000)
  assert.equal(await made, 'Helvetica')
  // The same when the answer starts and then stops.
  const stopped = new Response(new ReadableStream())
  answerWith(async () => stopped.clone())
  const second = fontOf()
  await new Promise((done) => setImmediate(done))
  t.mock.timers.tick(5000)
  assert.equal(await second, 'Helvetica')
})

test('an answer that is not a font is not kept: a page of the site, an empty or a cut file, an error', async () => {
  const font = readFileSync('public/fonts/arimo-regular.ttf')
  const page = '<!DOCTYPE html><title>Sign in</title>'
  for (const body of [page, page + ' '.repeat(400_000), '', font.subarray(0, 60_000)]) {
    answerWith(async () => new Response(body))
    assert.equal(await fontOf(), 'Helvetica', `${body.length}`)
  }
  answerWith(async () => new Response(font, { status: 503 }))
  assert.equal(await fontOf(), 'Helvetica')
  answerWith(async () => Promise.reject(new TypeError('Failed to fetch')))
  assert.equal(await fontOf(), 'Helvetica')
})

test('the next PDF asks again, without a reload, and good fonts are fetched once', async () => {
  answerWith(async (path) => new Response(readFileSync(`public${path}`)))
  assert.match(await fontOf(), /^Arimo/)
  assert.match(await fontOf(), /^Arimo/)
  assert.equal(asked, 2)
})
