/**
 * The weekly report .xlsx (Office Open XML), written with `fflate` like `lib/variations/variationWorkbook.ts`: SheetJS
 * community cannot write cell styles. The tabs, words and figures come in already built (`weeklyReportWorkbookSheets`);
 * this file draws them. Text cells are inline strings, so a value that starts with = + - @ is never read as a formula
 * (the text is also neutralised upstream); hours, days and money are numbers Excel can add up.
 */
import { strToU8, zipSync } from 'fflate'
import type { WeeklyReportWorkbookFormat, WeeklyReportWorkbookRowStyle, WeeklyReportWorkbookSheet } from '@/lib/canonical'

const NAVY = 'FF0F2744'
const WHITE = 'FFFFFFFF'

type Look = { bold?: boolean; size?: number; color?: string; fill?: string; line?: 'thin' | 'medium'; italic?: boolean }
const LOOKS: Record<WeeklyReportWorkbookRowStyle, Look> = {
  brand: { bold: true, size: 16, color: NAVY },
  title: { bold: true, size: 13, color: 'FF1D4ED8' },
  meta: { color: 'FF475569' },
  heading: { bold: true, size: 13, color: NAVY },
  columns: { bold: true, color: WHITE, fill: NAVY },
  row: { line: 'thin' },
  total: { bold: true, fill: 'FFE8EFF9', line: 'medium' },
  check: { color: 'FF475569' },
  grandTotal: { bold: true, size: 13, color: WHITE, fill: 'FF1D4ED8' },
  empty: { italic: true, color: 'FF64748B' },
  note: { italic: true, color: 'FF64748B' },
  blank: {},
}
const TONES = { good: { fill: 'FFE3F6EA', color: 'FF166534' }, warn: { fill: 'FFFEF3C7', color: 'FF92400E' } }
const HEIGHTS: Partial<Record<WeeklyReportWorkbookRowStyle, number>> = { brand: 24, title: 20, heading: 22, columns: 20, total: 20, check: 18, grandTotal: 24 }
/** Rows whose text runs over the cells beside it, never cut or wrapped. */
const RUNS_ON = new Set<WeeklyReportWorkbookRowStyle>(['brand', 'title', 'meta', 'heading', 'check', 'empty', 'note'])

function xml(value: string): string {
  // Characters XML 1.0 cannot hold are dropped.
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function column(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

/** The cell styles used, each once, in the order they are asked for. */
function styleBook(moneyFormat: string) {
  const fonts = ['<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>']
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']
  const cells = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  const formats: Record<WeeklyReportWorkbookFormat, number> = { money: 164, hours: 4, days: 4 }
  const idOf = (list: string[], entry: string) => {
    if (!list.includes(entry)) list.push(entry)
    return list.indexOf(entry)
  }
  return {
    id(style: WeeklyReportWorkbookRowStyle, options: { format?: WeeklyReportWorkbookFormat; right?: boolean; wrap?: boolean; tone?: 'good' | 'warn' }): number {
      const { format, right, wrap, tone } = options
      const look = { ...LOOKS[style], ...(tone ? TONES[tone] : {}) }
      const font = idOf(fonts, `<font>${look.bold ? '<b/>' : ''}${look.italic ? '<i/>' : ''}<sz val="${look.size ?? 11}"/><color rgb="${look.color ?? 'FF0F172A'}"/><name val="Calibri"/></font>`)
      const fill = look.fill ? idOf(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${look.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0
      const line = (side: string, on: boolean) => (on ? `<${side} style="${side === 'top' ? 'medium' : 'thin'}"><color rgb="${side === 'top' ? NAVY : 'FFDBE3ED'}"/></${side}>` : `<${side}/>`)
      const border = look.line ? idOf(borders, `<border><left/><right/>${line('top', look.line === 'medium')}${line('bottom', look.line === 'thin')}<diagonal/></border>`) : 0
      const align = `<alignment${right ? ' horizontal="right"' : ''} vertical="${style === 'row' ? 'top' : 'center'}"${wrap ? ' wrapText="1"' : ''}/>`
      return idOf(cells, `<xf numFmtId="${format ? formats[format] : 0}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`)
    },
    xml: () =>
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="${xml(moneyFormat)}"/></numFmts>` +
      `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${cells.length}">${cells.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  }
}

function sheetXml(sheet: WeeklyReportWorkbookSheet, styles: ReturnType<typeof styleBook>, first: boolean): string {
  /** Numbers stand on the right, and so do the names of their columns. */
  const isNumber = (r: number, c: number): boolean => {
    for (let at = r + 1; at < sheet.rows.length && sheet.rows[at].style !== 'blank'; at += 1) {
      const cell = sheet.rows[at].cells[c]
      if (typeof cell === 'object' && ('value' in cell || cell.tone === 'right')) return true
    }
    return false
  }
  let numeric: boolean[] = []
  const body = sheet.rows
    .map((row, r) => {
      if (row.style === 'columns') numeric = row.cells.map((_, c) => isNumber(r, c))
      // A row with no text is left out (Excel shows it as empty); some readers misplace rows after an empty <row/>.
      if (row.cells.length === 0) return ''
      const inTable = !RUNS_ON.has(row.style)
      const lead = row.cells[0]
      const tone = typeof lead === 'object' && 'text' in lead && lead.tone !== 'right' ? lead.tone : undefined
      const cells = row.cells
        .map((cell, c) => {
          const ref = `${column(c)}${r + 1}`
          if (typeof cell === 'object' && 'value' in cell) return `<c r="${ref}" s="${styles.id(row.style, { format: cell.format, right: true })}"><v>${cell.value}</v></c>`
          const text = typeof cell === 'string' ? cell : cell.text
          // Text runs on over the empty cells beside it, else (or when it is too long for them, `wrap`) it wraps in its own.
          const wrap = inTable && (Boolean(row.cells[c + 1]) || (typeof cell === 'object' && Boolean(cell.wrap)))
          const s = styles.id(row.style, { right: inTable && Boolean(numeric[c]), wrap, tone })
          // Blank cells inside a row are still written (empty, same style), so readers that need the first column
          // (Quick Look, Numbers) do not drop a row, and a total row is coloured from side to side.
          return text ? `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>` : `<c r="${ref}" s="${s}"/>`
        })
        .join('')
      const height = HEIGHTS[row.style] ? ` ht="${HEIGHTS[row.style]}" customHeight="1"` : ''
      return `<row r="${r + 1}"${height}>${cells}</row>`
    })
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${sheet.widths.map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${body}</sheetData>` +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    '</worksheet>'
  )
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPES = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

export function buildWeeklyReportWorkbookBytes(sheets: ReadonlyArray<WeeklyReportWorkbookSheet>, moneyFormat: string): Uint8Array {
  const styles = styleBook(moneyFormat)
  const parts = sheets.map((sheet, index) => sheetXml(sheet, styles, index === 0))
  const each = (write: (sheet: WeeklyReportWorkbookSheet, id: number) => string) => sheets.map((sheet, index) => write(sheet, index + 1)).join('')
  const stylesId = sheets.length + 1
  return zipSync({
    '[Content_Types].xml': strToU8(
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${TYPES}.sheet.main+xml"/>` +
        each((_, id) => `<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="${TYPES}.worksheet+xml"/>`) +
        `<Override PartName="/xl/styles.xml" ContentType="${TYPES}.styles+xml"/></Types>`
    ),
    '_rels/.rels': strToU8(
      `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    ),
    'xl/workbook.xml': strToU8(
      `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${RELS}">` +
        `<sheets>${each((sheet, id) => `<sheet name="${xml(sheet.name)}" sheetId="${id}" r:id="rId${id}"/>`)}</sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        each((_, id) => `<Relationship Id="rId${id}" Type="${RELS}/worksheet" Target="worksheets/sheet${id}.xml"/>`) +
        `<Relationship Id="rId${stylesId}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`
    ),
    'xl/styles.xml': strToU8(styles.xml()),
    ...Object.fromEntries(parts.map((part, index) => [`xl/worksheets/sheet${index + 1}.xml`, strToU8(part)])),
  })
}
