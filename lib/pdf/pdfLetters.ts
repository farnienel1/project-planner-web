/**
 * The letters of a PDF (rulebook 1.193.0): nothing typed is ever printed as "?" or left out.
 *
 * An ordinary document is drawn in the PDF standard's own Helvetica: no font file, as small and as fast as ever. Only
 * when its words have a letter Helvetica lacks ("Łukasz", "Иван Петров", "≤") is it drawn in our copy of Arimo, whose
 * letters are as wide as Helvetica's (Latin, Greek and Cyrillic; `public/fonts`, SIL Open Font License 1.1, OFL.txt).
 * A line with a letter that has none either (Arabic, Chinese, an emoji, ✓) is drawn by the browser and put on the page
 * as a picture: the browser has those letters, joins them and writes them from right to left. The same is done for every
 * line Helvetica cannot draw when our font did not come within a few seconds, so a PDF never waits for the network.
 */
import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib'
import { siteAuditReportText, siteAuditReportTextWidth } from '@/lib/canonical'
import { winAnsiCanDraw } from '@/lib/timesheets/invoicePdf'

type Color = readonly [number, number, number]
export type LetterPlace = { x: number; y: number; size: number; bold?: boolean; color: Color }
type Glyph = { id: number; codePoints: number[]; advanceWidth: number }

/** The part of `fontkit` pdf-lib asks for, read from one of our own plain TrueType files: one letter, one glyph. */
function readFont(data: Uint8Array, bold: boolean) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const u16 = (at: number) => view.getUint16(at)
  const tables: Record<string, number> = {}
  for (let i = 0; i < u16(4); i += 1) {
    const [start, length] = [view.getUint32(20 + i * 16), view.getUint32(24 + i * 16)]
    if (start + length > data.byteLength) throw new Error('Not a whole font.')
    tables[String.fromCharCode(...data.subarray(12 + i * 16, 16 + i * 16))] = start
  }
  const { head, hhea, hmtx, cmap } = tables
  const unitsPerEm = u16(head + 18)
  const measured = u16(hhea + 34)
  const glyphs = new Map<number, Glyph>()
  // The character table, format 4: runs of letters.
  const map = cmap + view.getUint32(cmap + 8)
  const runs = u16(map + 6) / 2
  for (let run = 0; run < runs; run += 1) {
    const [last, first, delta] = [14 + run * 2, 16 + runs * 2 + run * 2, 16 + runs * 4 + run * 2].map((at) => u16(map + at))
    const offsetAt = map + 16 + runs * 6 + run * 2
    const offset = u16(offsetAt)
    for (let code = first; code <= last && code !== 0xffff; code += 1) {
      const id = ((offset ? u16(offsetAt + offset + (code - first) * 2) : code) + delta) & 0xffff
      if (id) glyphs.set(code, { id, codePoints: [code], advanceWidth: u16(hmtx + Math.min(id, measured - 1) * 4) })
    }
  }
  if (!glyphs.has(0x141)) throw new Error('Not one of our fonts.') // No "Ł": something else came in place of the file.
  const none = (code: number): Glyph => ({ id: 0, codePoints: [code], advanceWidth: siteAuditReportTextWidth(String.fromCodePoint(code), unitsPerEm, bold) })
  return {
    postscriptName: bold ? 'Arimo-Bold' : 'Arimo-Regular',
    unitsPerEm,
    ascent: view.getInt16(hhea + 4),
    descent: view.getInt16(hhea + 6),
    italicAngle: 0,
    bbox: { minX: view.getInt16(head + 36), minY: view.getInt16(head + 38), maxX: view.getInt16(head + 40), maxY: view.getInt16(head + 42) },
    post: { isFixedPitch: false },
    head: { macStyle: { italic: false } },
    characterSet: [...glyphs.keys()],
    glyphForCodePoint: (code: number) => glyphs.get(code) ?? none(code),
    layout: (text: string) => ({ glyphs: Array.from(text, (char) => glyphs.get(char.codePointAt(0) ?? 0) ?? none(char.codePointAt(0) ?? 0)) }),
  }
}

type OwnFont = { data: Uint8Array; font: ReturnType<typeof readFont> }
/** How long a PDF waits for our fonts, in milliseconds. */
const FONT_WAIT = 5000
let fonts: Promise<OwnFont[] | null> | null = null
let failedBefore = false
/** Our two fonts, fetched once from our own site; null when they do not come in time or the answer is not a font. Only
 * fonts that could be read are kept: after a failure the next PDF asks the site again, never the browser's own copy of
 * what failed, and a request that did not answer is stopped, or the browser would let the next one wait behind it. */
function ownFonts(): Promise<OwnFont[] | null> {
  if (fonts) return fonts
  const stop = new AbortController()
  const cache = failedBefore ? 'reload' : 'default'
  const read = async (name: string, bold: boolean): Promise<OwnFont> => {
    const answer = await fetch(`/fonts/${name}.ttf`, { signal: stop.signal, cache })
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`)
    const data = new Uint8Array(await answer.arrayBuffer())
    return { data, font: readFont(data, bold) }
  }
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, refuse) => {
    timer = setTimeout(() => refuse(new Error('The fonts did not come in time.')), FONT_WAIT)
  })
  fonts = Promise.race([Promise.all([read('arimo-regular', false), read('arimo-bold', true)]), late])
    .catch(() => {
      stop.abort()
      failedBefore = true
      fonts = null
      return null
    })
    .finally(() => clearTimeout(timer))
  return fonts
}

/** The app's own sums have a minus sign Helvetica lacks ("− 0.5h break"): drawn as its dash, it asks for no font. */
const withDash = (text: string) => text.replaceAll('−', '–')

const RIGHT_TO_LEFT_THEN_FIGURE = /((?:(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]|[\u061b\u061f\u0640])\p{M}*)(?=[^\p{L}\u061b\u061f]*[\p{N}\p{Sc}])/gu
/** A browser writes the figures after an Arabic or Hebrew word from right to left too ("18:00-07:30" for 07:30-18:00):
 * an invisible left-to-right mark (U+200E) after the word, or after its ؟ or ؛, keeps them, and what follows, as written. */
export function figuresLeftToRight(text: string): string {
  return text.replace(RIGHT_TO_LEFT_THEN_FIGURE, '$1\u200e')
}

/** One line as the browser writes it, four times as fine as the page; null where there is no browser. */
function linePicture(line: string, { size, bold, color }: LetterPlace): { png: string; width: number; height: number } | null {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas')
  const context = canvas?.getContext('2d')
  if (!canvas || !context) return null
  const text = figuresLeftToRight(line)
  const font = `${bold ? 'bold ' : ''}${size * 4}px Helvetica, Arial, sans-serif`
  context.font = font
  canvas.width = Math.ceil(context.measureText(text).width) + 4
  canvas.height = Math.ceil(size * 6.4)
  context.font = font
  context.fillStyle = `rgb(${color.map((part) => Math.round(part * 255)).join(',')})`
  context.fillText(text, 0, size * 4.8)
  return { png: canvas.toDataURL('image/png'), width: canvas.width / 4, height: canvas.height / 4 }
}

/** What a page needs to know of a font to place its words. */
export type PdfMeasure = { widthOfTextAtSize(text: string, size: number): number }
export type PdfLetters = {
  regular: PdfMeasure
  bold: PdfMeasure
  /** True when every letter can be drawn, false when the words need no more than Helvetica. */
  all: boolean
  /** Draws one line with its baseline at `y`. */
  draw(page: PDFPage, text: string, place: LetterPlace): void
  /** Puts the lines the browser drew on their pages; call once, before the PDF is saved. */
  finish(): Promise<void>
}

/** The fonts for a document with these words: `words` is anything that holds all of its text (the data it is made from). */
export async function pdfLetters(pdf: PDFDocument, words: unknown): Promise<PdfLetters> {
  const all = !winAnsiCanDraw(siteAuditReportText(JSON.stringify(words), true))
  const own = all ? await ownFonts() : null
  let has = winAnsiCanDraw
  if (own) {
    const [plain, heavy] = own
    const letters = new Set(plain.font.characterSet)
    has = (text) => Array.from(text).every((char) => letters.has(char.codePointAt(0) ?? 0))
    pdf.registerFontkit({ create: (data: Uint8Array) => (data === heavy.data ? heavy.font : plain.font) } as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  }
  const embedded = [await pdf.embedFont(own?.[0].data ?? StandardFonts.Helvetica), await pdf.embedFont(own?.[1].data ?? StandardFonts.HelveticaBold)]
  // Helvetica cannot measure a letter it does not have; the rulebook can.
  const measure = (bold: boolean): PdfMeasure => ({
    widthOfTextAtSize: (text, size) =>
      all && !own ? siteAuditReportTextWidth(withDash(text), size, bold) : embedded[bold ? 1 : 0].widthOfTextAtSize(withDash(text), size),
  })
  const pictures: Array<() => Promise<void>> = []
  return {
    regular: measure(false),
    bold: measure(true),
    all,
    draw(page, typed, place) {
      const text = withDash(typed)
      const { x, y, size, bold, color } = place
      const picture = has(text) ? null : linePicture(text, place)
      if (!picture) {
        // With neither our font nor a browser's canvas, the nearest letters Helvetica has: a PDF is always made.
        page.drawText(own || has(text) ? text : siteAuditReportText(text), { x, y, size, font: embedded[bold ? 1 : 0], color: rgb(color[0], color[1], color[2]) })
        return
      }
      // Never wider than the page kept for it.
      const width = Math.min(picture.width, siteAuditReportTextWidth(text, size, bold) + 1)
      pictures.push(async () => page.drawImage(await pdf.embedPng(picture.png), { x, y: y - picture.height + size * 1.2, width, height: picture.height }))
    },
    async finish() {
      for (const picture of pictures.splice(0)) await picture()
    },
  }
}

/** Draws these lines onto a finished PDF (the timesheet's, which is written without a PDF library). */
export async function addPdfLetters(bytes: Uint8Array, lines: ReadonlyArray<LetterPlace & { page: number; text: string }>): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes)
  const letters = await pdfLetters(pdf, lines)
  for (const line of lines) letters.draw(pdf.getPage(line.page), line.text, line)
  await letters.finish()
  return pdf.save()
}
