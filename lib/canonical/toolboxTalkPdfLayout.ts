/**
 * §39 (point 151, 1.188.0; Android P471): the toolbox talk PDF, one layout for every app: a talk from the library, a talk
 * sent to people, and the signed one with its sign-off table. The website's page, drawn here before in
 * `lib/healthSafety/toolboxTalkPdf.ts`. It gives the same drawing steps as the site audit report (§29), so an app draws
 * them with the code it has for that report. Standard Helvetica, measured by `siteAuditReportTextWidth`; every time is
 * the organisation's.
 */
import { zoneOrLondon } from './dayKeys'
import { englishInstantDayText, englishInstantStampText } from './englishText'
import { normalizeDocumentId } from './scheduleSources'
import {
  siteAuditReportFitLine,
  siteAuditReportText,
  siteAuditReportTextWidth,
  wrapSiteAuditReportText,
  type SiteAuditReportOp,
  type SiteAuditReportPage,
} from './siteAuditReport'
import { staffTradeLabel } from './staffTrade'
import { personSignatureName } from './timesheetNotices'

export const TOOLBOX_TALK_PDF_PAGE = { width: 595, height: 842 } as const

const COLORS = {
  navy: '#0E1F33',
  cyan: '#2BBBEF',
  amber: '#E69F29',
  ink: '#16202E',
  slate: '#5B6B80',
  line: '#E6EEF5',
  body: '#2F3E50',
  label: '#9AA6B4',
  blueTint: '#E8F0FF',
  blue: '#2563EB',
  greyTint: '#EEF3F9',
  greenTint: '#E4F7EE',
  green: '#1AA564',
  card: '#F6F9FC',
  white: '#FFFFFF',
  refMuted: '#8099B8',
  headerMuted: '#9EB3CF',
  waiting: '#C9A24A',
  rule: '#C9D6E3',
  zebra: '#FAFCFE',
} as const

const MARGIN = 26
const WIDTH = TOOLBOX_TALK_PDF_PAGE.width - MARGIN * 2
const BOTTOM = TOOLBOX_TALK_PDF_PAGE.height - 46
const ROW = 32
/** Each further line of a name, trade or time in the sign-off table makes its row this much taller. */
const ROW_LINE = 12
/** The most lines one part of a row holds, so a row never runs off the page (52 is a later page's top). */
const ROW_MAX_LINES = Math.floor((BOTTOM - 52 - ROW * 2) / ROW_LINE) + 1

export type ToolboxTalkPdfInput = {
  talk: {
    id: string
    referenceCode?: string | null
    title?: string | null
    isGeneral?: boolean | null
    trades?: ReadonlyArray<string> | null
    purpose?: string | null
    keyPoints?: ReadonlyArray<string> | null
    status?: string | null
    version?: number | null
  }
  /** The talk as it was sent; null for one opened in the library. */
  issue?: { weekCommencingMs?: number | null } | null
  signatures?: ReadonlyArray<{
    id: string
    userId: string
    status?: string | null
    signedAtMs?: number | null
    /** The signature picture's size in pixels; null when there is none or it cannot be read (a line is drawn). */
    image?: { width: number; height: number } | null
  }> | null
  users?: ReadonlyArray<{
    id: string
    firstName?: string | null
    surname?: string | null
    email?: string | null
    tradeTypePreset?: string | null
    tradeTypeCustom?: string | null
  }> | null
  /** The job, as the page prints it ("C123"). */
  projectLabel?: string | null
  timeZone?: string | null
  /**
   * Rulebook 1.193.0: true when the app can draw every letter (the phones, and the website with its own font), so
   * "Łukasz" and "Иван Петров" are printed as typed. Without it a letter Helvetica lacks is replaced, as before.
   */
  drawsAllLetters?: boolean
}

export type ToolboxTalkPdfLayout = {
  page: { width: number; height: number }
  /** The file's own title, author and subject. */
  info: { title: string; author: string; subject: string }
  /** `image` steps name a signature's picture `signature:{signature id}`. */
  pages: SiteAuditReportPage[]
}

/** The `ref` of a signature's picture on the page. */
export function toolboxTalkPdfSignatureRef(signatureId: string): string {
  return `signature:${signatureId}`
}

export function toolboxTalkPdfLayout(input: ToolboxTalkPdfInput): ToolboxTalkPdfLayout {
  const { talk } = input
  const zone = zoneOrLondon(input.timeZone)
  const allLetters = input.drawsAllLetters === true
  const wrap = (value: unknown, size: number, maxWidth: number, bold = false) => wrapSiteAuditReportText(value, size, maxWidth, bold, allLetters)
  const reference = siteAuditReportText(talk.referenceCode || talk.id, allLetters)
  const version = talk.version || 1
  const pages: SiteAuditReportPage[] = []
  let ops: SiteAuditReportOp[] = []
  let top = 0

  const text = (value: string, x: number, baseline: number, size: number, bold: boolean, color: string) => {
    if (value) ops.push({ kind: 'text', x, baseline, size, bold, color, text: value })
  }
  const box = (x: number, y: number, w: number, h: number, fill: string, stroke?: string) =>
    ops.push({ kind: 'rect', x, y, w, h, fill, ...(stroke ? { stroke } : {}) })
  const line = (x1: number, y1: number, x2: number, y2: number) => ops.push({ kind: 'line', x1, y1, x2, y2, color: COLORS.line, width: 0.6 })
  const wordmark = (baseline: number, size: number) => {
    text('PROJECT', MARGIN, baseline, size, true, COLORS.white)
    text('PLANNER', MARGIN + siteAuditReportTextWidth('PROJECT ', size, true), baseline, size, true, COLORS.cyan)
  }
  const newPage = () => {
    ops = []
    pages.push({ number: pages.length + 1, ops })
  }
  const footer = () => {
    box(MARGIN, TOOLBOX_TALK_PDF_PAGE.height - 33, WIDTH, 1, COLORS.line)
    text(
      siteAuditReportFitLine(`Generated by Project Planner · ${reference} · v${version}`, 9.5, WIDTH, false, allLetters),
      MARGIN, TOOLBOX_TALK_PDF_PAGE.height - 16, 9.5, false, COLORS.label
    )
  }
  const nextPage = () => {
    footer()
    newPage()
    box(0, 0, TOOLBOX_TALK_PDF_PAGE.width, 36, COLORS.navy)
    wordmark(24, 11)
    top = 52
  }
  const ensure = (height: number) => {
    if (top + height > BOTTOM) nextPage()
  }
  const sectionTitle = (title: string) => {
    ensure(28)
    text(title, MARGIN, top + 11, 11, true, COLORS.cyan)
    top += 16
    box(MARGIN, top, WIDTH, 2, COLORS.line)
    top += 10
  }

  newPage()
  box(0, 0, TOOLBOX_TALK_PDF_PAGE.width, 92, COLORS.navy)
  box(0, 92, TOOLBOX_TALK_PDF_PAGE.width, 4, COLORS.amber)
  wordmark(44, 13)
  text('TOOLBOX TALK', MARGIN, 64, 11, false, COLORS.headerMuted)
  const refX = TOOLBOX_TALK_PDF_PAGE.width - 160
  text('REF', refX, 38, 10, true, COLORS.refMuted)
  text(siteAuditReportFitLine(reference, 16, 134, true, allLetters), refX, 58, 16, true, COLORS.white)

  top = 114
  for (const row of wrap(talk.title, 22, WIDTH, true)) {
    ensure(26)
    text(row, MARGIN, top + 22, 22, true, COLORS.ink)
    top += 26
  }
  top += 8

  const trades = (talk.trades ?? []).filter(Boolean)
  const status = (talk.status || 'approved').trim()
  const pills: Array<[string, string, string]> = [
    [reference, COLORS.blueTint, COLORS.blue],
    [talk.isGeneral || trades.length === 0 ? 'General H&S' : trades.join(', '), COLORS.greyTint, COLORS.slate],
    [`v${version}`, COLORS.greyTint, COLORS.slate],
    [status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Approved', COLORS.greenTint, COLORS.green],
  ]
  let pillX = MARGIN
  let pillH = 18
  ensure(34)
  for (const [label, fill, color] of pills) {
    // One that does not fit starts a new row; a list of trades wider than the page takes more lines.
    const rows = wrap(label, 10.5, WIDTH - 20, true)
    const width = Math.max(...rows.map((row) => siteAuditReportTextWidth(row, 10.5, true))) + 20
    if (pillX > MARGIN && pillX + width > MARGIN + WIDTH) {
      pillX = MARGIN
      top += pillH + 6
      pillH = 18
      ensure(34 + (rows.length - 1) * 13)
    }
    pillH = Math.max(pillH, 18 + (rows.length - 1) * 13)
    box(pillX, top, width, 18 + (rows.length - 1) * 13, fill)
    rows.forEach((row, index) => text(row, pillX + 10, top + 13 + index * 13, 10.5, true, color))
    pillX += width + 8
  }
  top += pillH + 16

  const weekMs = input.issue?.weekCommencingMs
  const cards: Array<[string, string]> = [
    ['PROJECT', input.projectLabel || (input.issue ? 'Project' : 'Library talk')],
    ['WEEK COMMENCING', typeof weekMs === 'number' && Number.isFinite(weekMs) ? `W/C ${englishInstantDayText(new Date(weekMs), zone, 'dayShortMonthYear')}` : 'W/C -'],
    ['PRESENTED BY', 'Project Planner'],
  ]
  const cardW = (WIDTH - 24) / 3
  const cardRows = cards.map(([, value]) => wrap(value, 12, cardW - 20, true))
  const cardH = 58 + (Math.max(...cardRows.map((rows) => rows.length)) - 1) * 15
  ensure(cardH + 16)
  cards.forEach(([label], index) => {
    const x = MARGIN + index * (cardW + 12)
    box(x, top, cardW, cardH, COLORS.card, COLORS.line)
    text(label, x + 10, top + 24, 9, true, COLORS.label)
    cardRows[index].forEach((row, at) => text(row, x + 10, top + 44 + at * 15, 12, true, COLORS.ink))
  })
  top += cardH + 16

  sectionTitle('PURPOSE')
  for (const row of wrap((talk.purpose ?? '').trim() || '-', 12.5, WIDTH)) {
    ensure(16)
    text(row, MARGIN, top + 12, 12.5, false, COLORS.body)
    top += 16
  }
  top += 8

  sectionTitle('KEY CONTROL POINTS')
  const points = (talk.keyPoints ?? []).filter((point) => String(point ?? '').trim())
  for (const point of points.length ? points : ['-']) {
    const rows = wrap(point, 12, WIDTH - 20)
    rows.forEach((row, index) => {
      // A point that fits on a page is never split; a longer one runs on, line by line.
      ensure(index === 0 && rows.length * 15 + 4 <= BOTTOM - 52 ? rows.length * 15 + 4 : 19)
      if (index === 0) ops.push({ kind: 'circle', cx: MARGIN + 4, cy: top + 8, r: 3.5, fill: COLORS.cyan })
      text(row, MARGIN + 16, top + 12, 12, false, COLORS.body)
      top += 15
    })
    top += 6
  }
  top += 6

  sectionTitle('REFERENCES')
  ensure(40)
  box(MARGIN, top, WIDTH, 34, COLORS.card)
  box(MARGIN, top, 3, 34, COLORS.amber)
  text('Master RAMS  ·  Relevant legislation  ·  Permit to Work (where applicable)', MARGIN + 12, top + 22, 11, false, COLORS.slate)
  top += 48

  const columns = [0.26, 0.2, 0.34, 0.2].map((share) => WIDTH * share)
  const [nameX, tradeX, signatureX, dateX] = [0, 1, 2, 3].map((index) => MARGIN + columns.slice(0, index).reduce((sum, width) => sum + width, 0))
  const tableHeader = () => {
    box(MARGIN, top, WIDTH, ROW, COLORS.navy)
    const headings: Array<[string, number]> = [['NAME', nameX], ['TRADE', tradeX], ['SIGNATURE', signatureX], ['DATE & TIME', dateX]]
    for (const [heading, x] of headings) text(heading, x + 8, top + 21, 8.5, true, COLORS.white)
    top += ROW
  }

  const usersById = new Map((input.users ?? []).map((user) => [normalizeDocumentId(user.id), user]))
  const signatures = [...(input.signatures ?? [])].sort((a, b) => (b.signedAtMs || 0) - (a.signedAtMs || 0))
  // Never cut: a long name, trade or time goes on over the next line and its row grows.
  const cells = signatures.map((signature) => {
    const user = usersById.get(normalizeDocumentId(signature.userId))
    const trade = user ? staffTradeLabel(user.tradeTypePreset, user.tradeTypeCustom) : '—'
    const when = signature.signedAtMs ? englishInstantStampText(new Date(signature.signedAtMs), zone) : 'Awaiting'
    return {
      name: wrap(user ? personSignatureName(user) : signature.userId, 10, columns[0] - 14, true),
      trade: trade === '—' ? [] : wrap(trade, 10, columns[1] - 14),
      when: wrap(when, 9, columns[3] - 12),
    }
  })
  const lineCount = (index: number) => Math.max(1, cells[index]?.name.length ?? 1, cells[index]?.trade.length ?? 1, cells[index]?.when.length ?? 1)
  const rowHeight = (lines: number) => ROW + (Math.min(lines, ROW_MAX_LINES) - 1) * ROW_LINE

  // The heading stays with the table's own header and its first row.
  ensure(20 + ROW + rowHeight(lineCount(0)))
  text('ATTENDEE SIGN-OFF', MARGIN, top + 12, 11, true, COLORS.ink)
  top += 20
  tableHeader()

  // A talk nobody was sent has two empty rows, to sign on paper.
  for (let index = 0; index < Math.max(signatures.length, 2); index += 1) {
    const signature = signatures[index]
    const count = lineCount(index)
    // One part, unless a row is taller than a page: then it runs on over the next page.
    for (let from = 0; from < count; from += ROW_MAX_LINES) {
      const shown = Math.min(count - from, ROW_MAX_LINES)
      const height = rowHeight(shown)
      if (top + height > BOTTOM) {
        nextPage()
        tableHeader()
      }
      if (index % 2 === 1) box(MARGIN, top, WIDTH, height, COLORS.zebra)
      line(MARGIN, top + height, MARGIN + WIDTH, top + height)
      for (const x of [MARGIN, tradeX, signatureX, dateX, MARGIN + WIDTH]) line(x, top, x, top + height)
      if (signature) {
        const signed = signature.status === 'signed'
        /** The cell's lines for this part, in the middle of the row's height. */
        const cell = (all: string[], x: number, baseline: number, size: number, bold: boolean, color: string) => {
          const lines = all.slice(from, from + ROW_MAX_LINES)
          const first = top + baseline + ((shown - lines.length) * ROW_LINE) / 2
          lines.forEach((value, at) => text(value, x, first + at * ROW_LINE, size, bold, color))
        }
        cell(cells[index].name, nameX + 8, 21, 10, true, COLORS.ink)
        cell(cells[index].trade, tradeX + 8, 21, 10, false, COLORS.slate)
        const picture = signed && signature.image && signature.image.width > 0 && signature.image.height > 0 ? signature.image : null
        if (picture && from === 0) {
          const scale = Math.min((columns[2] - 16) / picture.width, (ROW - 8) / picture.height, 1)
          const h = picture.height * scale
          ops.push({ kind: 'image', ref: toolboxTalkPdfSignatureRef(signature.id), x: signatureX + 8, y: top + (height - h) / 2, w: picture.width * scale, h })
        } else if (from === 0) {
          box(signatureX + 8, top + height / 2, columns[2] - 16, 0.8, COLORS.rule)
        }
        cell(cells[index].when, dateX + 6, 20, 9, false, signed ? COLORS.slate : COLORS.waiting)
      }
      top += height
    }
  }

  const signedCount = signatures.filter((signature) => signature.status === 'signed').length
  ensure(20)
  text(`${signedCount} of ${Math.max(signatures.length, 1)} operatives signed.`, MARGIN, top + 14, 10.5, true, COLORS.slate)
  footer()

  const title = siteAuditReportText(talk.title, allLetters).replace(/\n/g, ' ')
  return { page: { ...TOOLBOX_TALK_PDF_PAGE }, info: { title, author: 'Project Planner', subject: `Toolbox talk ${reference}` }, pages }
}
