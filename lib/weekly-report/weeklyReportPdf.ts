import { PDFDocument, rgb, type PDFPage } from 'pdf-lib'
import { formatReportPeriodLabel } from '@/lib/weekly-report/invoicingPeriodUtils'
import { currencySymbol, documentBrandRow, siteAuditGraphemes, siteAuditReportText, wrapSiteAuditReportText } from '@/lib/canonical'
import { familyLogo } from '@/lib/pdf/invoiceFamilyPdf'
import { pdfLetters, type PdfLetters } from '@/lib/pdf/pdfLetters'
import { WEEKLY_REPORT_BRAND, weeklyReportGeneratedLabel, weeklyReportSections } from '@/lib/weekly-report/weeklyReportSections'
import type { WeeklyReportData } from '@/lib/weekly-report/weeklyReportData'

type Ink = [number, number, number]

const PAGE_W = 842
const PAGE_H = 595
const MARGIN = 28
const BAND = 78
const NAVY = rgb(0.059, 0.153, 0.267)
const BLUE = rgb(0.114, 0.306, 0.847)
const WHITE: Ink = [1, 1, 1]
const INK: Ink = [0.08, 0.11, 0.16]
const GREEN: Ink = [0.08, 0.33, 0.18]
const ROW = rgb(0.973, 0.98, 0.988)
const LINE = rgb(0.86, 0.89, 0.93)

/** Plain quotes, dashes and marks; every letter stays (it is drawn by `pdfLetters`). */
function pdfText(value: string): string {
  const plain = value
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2013|\u2014|\u2212/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2713/g, 'OK')
  return siteAuditReportText(plain, true).replace(/\n/g, ' ')
}

type Draw = {
  doc: PDFDocument
  page: PDFPage
  y: number
  letters: PdfLetters
}

/** One line of text with its baseline at `y`. */
function put(draw: Draw, text: string, x: number, y: number, size: number, bold: boolean, color: Ink): void {
  draw.letters.draw(draw.page, text, { x, y, size, bold, color })
}

/**
 * Rulebook §29.1: the logo alone at the right of the band, on its white tile, as the iPhone draws it. Returns the width the
 * company name has at the left. No logo, or one that cannot be read: the name has the whole band.
 */
async function bandLogo(draw: Draw, url: string | undefined): Promise<number> {
  const width = PAGE_W - MARGIN * 2
  const image = await familyLogo(draw.doc, url)
  if (!image) return width
  const row = (y: number) =>
    documentBrandRow({ y, right: PAGE_W - MARGIN, maxWidth: 160, name: '', logo: { width: image.width, height: image.height }, logoPadding: 4 })
  const brand = row((BAND - row(0).height) / 2)
  if (!brand.logo) return width
  const { tile, logo } = brand
  if (tile) draw.page.drawRectangle({ x: tile.x, y: PAGE_H - tile.y - tile.h, width: tile.w, height: tile.h, color: rgb(1, 1, 1) })
  draw.page.drawImage(image, { x: logo.x, y: PAGE_H - logo.y - logo.h, width: logo.w, height: logo.h })
  return width - brand.width - 16
}

function addPage(draw: Draw): void {
  draw.page = draw.doc.addPage([PAGE_W, PAGE_H])
  draw.y = PAGE_H - MARGIN
}

function ensure(draw: Draw, height: number): void {
  if (draw.y - height < MARGIN) addPage(draw)
}

function section(draw: Draw, title: string): void {
  ensure(draw, 28)
  draw.y -= 22
  draw.page.drawRectangle({
    x: MARGIN,
    y: draw.y - 4,
    width: PAGE_W - MARGIN * 2,
    height: 18,
    color: BLUE,
  })
  put(draw, pdfText(title), MARGIN + 8, draw.y, 10, true, WHITE)
  draw.y -= 16
}

/** A column's heading (our own words), shortened when its column is too narrow for it. */
function fitText(letters: PdfLetters, text: string, size: number, maxWidth: number): string {
  const clean = pdfText(text)
  if (letters.bold.widthOfTextAtSize(clean, size) <= maxWidth) return clean
  const clipped = siteAuditGraphemes(clean)
  while (clipped.length > 1 && letters.bold.widthOfTextAtSize(`${clipped.join('')}...`, size) > maxWidth) clipped.pop()
  return clipped.length > 0 ? `${clipped.join('')}...` : ''
}

/** A cell or note on as many lines as it needs: a name is never cut. One that fits is one line. */
function cellLines(letters: PdfLetters, text: string, bold: boolean, maxWidth: number): string[] {
  const clean = pdfText(text)
  const fits = (bold ? letters.bold : letters.regular).widthOfTextAtSize(clean, 8) <= maxWidth
  return fits ? [clean] : wrapSiteAuditReportText(clean, 8, maxWidth, bold, true)
}

/** Each further line of a cell makes its row this much taller; a row of more lines runs on as another row. */
const CELL_LINE = 9.5
const ROW_MAX_LINES = 40

const AMBER = rgb(0.996, 0.953, 0.78)
const AMBER_INK: Ink = [0.57, 0.25, 0.05]

function table(draw: Draw, headers: string[], rows: string[][], options: { weights?: number[]; tones?: ReadonlyArray<string | null> } = {}): void {
  const width = PAGE_W - MARGIN * 2
  const weights = options.weights && options.weights.length === headers.length ? options.weights : headers.map(() => 1)
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const widths = weights.map((weight) => (width * weight) / sum)
  const xs = widths.map((_, index) => MARGIN + widths.slice(0, index).reduce((a, b) => a + b, 0))
  const rowHeight = 14
  const textWidthOf = (index: number) => Math.max(widths[index] - 6, 8)

  const paintHeader = () => {
    ensure(draw, rowHeight + 4)
    draw.page.drawRectangle({
      x: MARGIN,
      y: draw.y - rowHeight + 4,
      width,
      height: rowHeight,
      color: NAVY,
    })
    headers.forEach((header, index) => {
      put(draw, fitText(draw.letters, header, 7, textWidthOf(index)), xs[index] + 3, draw.y - 7, 7, true, WHITE)
    })
    draw.y -= rowHeight
  }

  paintHeader()
  // Stripes count drawn rows only, so a blank gap row (the Pay Summary between people) never flips the pattern.
  let stripe = 0
  rows.forEach((row, rowIndex) => {
    if (row.every((cell) => cell === '')) {
      draw.y -= 10
      return
    }
    stripe += 1
    const tone = options.tones?.[rowIndex] ?? null
    const total = tone === 'total' || (!options.tones && row.some((cell) => /total/i.test(cell)))
    const warn = tone === 'warn'
    const cells = row.map((cell, index) => {
      // A check line spans the row from its cell (it is the only text on the row).
      const spans = warn || tone === 'good' ? row.slice(index + 1).every((rest) => rest === '') : false
      return cellLines(draw.letters, cell, total || warn, spans ? PAGE_W - MARGIN - xs[index] - 6 : textWidthOf(index))
    })
    const count = Math.max(...cells.map((lines) => lines.length))
    for (let from = 0; from < count; from += ROW_MAX_LINES) {
      const height = rowHeight + (Math.min(count - from, ROW_MAX_LINES) - 1) * CELL_LINE
      if (draw.y - height < MARGIN) {
        addPage(draw)
        paintHeader()
      }
      if (stripe % 2 === 0 || total || warn) {
        draw.page.drawRectangle({
          x: MARGIN,
          y: draw.y - height + 4,
          width,
          height,
          color: warn ? AMBER : total ? rgb(0.9, 0.97, 0.93) : ROW,
        })
      }
      cells.forEach((lines, index) => {
        lines.slice(from, from + ROW_MAX_LINES).forEach((line, at) => {
          put(draw, line, xs[index] + 3, draw.y - 7 - at * CELL_LINE, 8, total || warn, warn ? AMBER_INK : total || tone === 'good' ? GREEN : INK)
        })
      })
      draw.page.drawLine({
        start: { x: MARGIN, y: draw.y - height + 4 },
        end: { x: PAGE_W - MARGIN, y: draw.y - height + 4 },
        thickness: 0.4,
        color: LINE,
      })
      draw.y -= height
    }
  })
}

export async function buildWeeklyReportPdf(data: WeeklyReportData): Promise<Uint8Array> {
  const symbol = currencySymbol(data.currencyCode)
  const drawable = /^[\x20-\x7E\xA0-\xFF\u20AC]+$/.test(symbol)
  // Organisation money (`formatMoney`) as Helvetica can draw it : an undrawable symbol becomes the code.
  const pdfCell = (cell: string) => (drawable || !symbol ? cell : cell.split(symbol).join(`${String(data.currencyCode).toUpperCase()} `))
  const doc = await PDFDocument.create()
  const periodLabel = formatReportPeriodLabel(data.reportPeriod.start, data.reportPeriod.end)
  const generatedLabel = weeklyReportGeneratedLabel(data)
  // Rulebook 1.51.0 (Q4f): the same sections and rows as the screen, the HTML and the Excel file.
  const sections = weeklyReportSections(data).map((part) => ({ ...part, rows: part.rows.map((row) => row.map(pdfCell)) }))
  const words = pdfText(JSON.stringify([sections, data.organizationName, data.invoicingPeriodLabel, periodLabel, generatedLabel]))
  const draw: Draw = {
    doc,
    page: doc.addPage([PAGE_W, PAGE_H]),
    y: PAGE_H - MARGIN,
    letters: await pdfLetters(doc, words),
  }

  draw.page.drawRectangle({ x: 0, y: PAGE_H - BAND, width: PAGE_W, height: BAND, color: NAVY })
  const nameWidth = await bandLogo(draw, data.companyLogoURL)
  const name = pdfText(data.organizationName || 'Weekly report')
  let nameSize = 16
  while (nameSize > 4 && draw.letters.bold.widthOfTextAtSize(name, nameSize) > nameWidth) nameSize -= 0.5
  put(draw, WEEKLY_REPORT_BRAND, MARGIN, PAGE_H - 22, 8, true, [0.58, 0.77, 0.99])
  put(draw, name, MARGIN, PAGE_H - 40, nameSize, true, WHITE)
  put(draw, 'WEEKLY REPORT', MARGIN, PAGE_H - 56, 9, true, [0.75, 0.86, 0.99])
  put(draw, pdfText(`Period: ${periodLabel}    Invoicing period: ${data.invoicingPeriodLabel}`), MARGIN, PAGE_H - 70, 8, false, WHITE)
  draw.y = PAGE_H - 96
  put(draw, pdfText(`Generated ${generatedLabel}`), MARGIN, draw.y, 8, false, INK)
  draw.y -= 8

  for (const part of sections) {
    section(draw, part.title)
    const rows = part.rows.length ? part.rows : [[part.empty, ...part.headers.slice(1).map(() => '')]]
    table(draw, part.headers, rows, { weights: part.weights, tones: part.rows.length ? part.tones : undefined })
    if (part.note) table(draw, [''], cellLines(draw.letters, part.note, false, PAGE_W - MARGIN * 2 - 6).map((line) => [line]))
  }

  await draw.letters.finish()
  return doc.save()
}

export function downloadWeeklyReportPdf(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
