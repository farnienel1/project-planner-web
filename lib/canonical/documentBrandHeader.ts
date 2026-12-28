/**
 * The brand row at the top of every document that can carry the company logo (rulebook 1.112.0 §29.1; owner report
 * 7 Dec: "logo and company name don't align well on site audits. check all other docs"). One layout for the documents
 * that draw the company logo: the site audit report (web and iOS), the overtime / price work / expenses / PAYE claim
 * reports and their evidence pages (web `lib/pdf/invoiceFamilyPdf.ts`; iOS `OvertimeReportPDFLayout`,
 * `PayeClaimReportPDF`) and the iOS weekly report (`WeeklyReportExportBuilder`, on a white tile in the navy band).
 * The website's weekly report draws it the same way since 1.203.2. The personal site audit draws no logo and does not use it:
 *
 * - the logo and the company name sit on one row, the name to the right of the logo;
 * - the logo is fitted whole inside `logoMaxWidth` × `logoMaxHeight` (aspect ratio kept, never cropped or stretched);
 * - the name is vertically centred on the logo (its capital letters centred on the logo's middle), at most
 *   `nameMaxLines` lines in its own column beside the logo — it never wraps under the logo; a longer name ends "…";
 * - with no logo, the name stands alone (or after the initials badge where a document has one);
 * - the row hugs the right margin at the top of the header (owner decision 17 Nov: the logo top right): logo, gap,
 *   name. The site audit report centres its "SITE AUDIT REPORT" line on the row; the other reports centre the row on
 *   their title's capitals, and the title wraps in the space to its left.
 *
 * Pure geometry in points from the top-left, with the Helvetica widths the site audit report already uses
 * (`siteAuditReportTextWidth`), so pdf-lib and UIKit place the row in the same spot.
 */
import { siteAuditGraphemes, siteAuditReportFitLine, siteAuditReportText, siteAuditReportTextWidth, wrapSiteAuditReportText } from './siteAuditReport'

export const DOCUMENT_BRAND_HEADER = Object.freeze({
  /** The tallest the logo is drawn, in points (its tile's padding, where a document draws one, is outside this). */
  logoMaxHeight: 44,
  /** The widest the logo is drawn, in points (a very wide logo is fitted by width instead). */
  logoMaxWidth: 150,
  /** Space between the logo (or its tile) and the company name. */
  gap: 12,
  /** The company name: Helvetica Bold at this size. */
  nameSize: 14,
  nameLineHeight: 17,
  nameMaxLines: 2,
  /** Helvetica's capital height as a share of the font size (the name's capitals are centred on the logo). */
  capHeight: 0.718,
})

export type DocumentBrandRowInput = {
  /** The row's top, in points from the page's top-left. */
  y: number
  /** The right edge the row hugs (the page's right margin). */
  right: number
  /** The widest the whole row may be (logo, gap and name); a longer name wraps or ends "…" within it. */
  maxWidth: number
  /** The company name (`organizations/{orgId}.name`); blank prints no name. */
  name?: unknown
  /** The logo's pixel size as loaded; null when there is none or it could not be read. */
  logo?: { width: number; height: number } | null
  /** Space around the logo inside its tile (the site audit draws a white tile on its navy band). Default 0. */
  logoPadding?: number
  /** With no logo, a square initials badge `logoMaxHeight` tall stands in its place (the site audit only). */
  initialsBadge?: boolean
  /**
   * A name longer than `nameMaxLines`: 'ellipsis' (default) ends the last line "…"; 'continue' returns the lines that do
   * not fit in `nameRest`, for a document that prints them elsewhere. No document uses 'continue' since 1.115.0 (the
   * site audit report ends the name "…" too).
   */
  nameOverflow?: 'ellipsis' | 'continue'
  /** Name size and line height when a document needs another size. */
  nameSize?: number
  nameLineHeight?: number
  /** Rulebook 1.193.0: true when the app can draw every letter, so none is replaced (`siteAuditReportText`). */
  drawsAllLetters?: boolean
}

export type DocumentBrandBox = { x: number; y: number; w: number; h: number }

export type DocumentBrandRow = {
  /** The row's left edge and width as drawn (the document's title column ends before `x`). */
  x: number
  width: number
  /** Height of the row (the taller of the logo slot and the name). */
  height: number
  /** Where the logo picture goes (already the logo's aspect ratio); null without a logo. */
  logo: DocumentBrandBox | null
  /** The logo with its padding (equal to `logo` when the padding is 0); null without a logo. */
  tile: DocumentBrandBox | null
  /** The initials badge when there is no logo and the document asked for one. */
  badge: (DocumentBrandBox & { initials: string; textX: number; baseline: number; size: number }) | null
  /** The company name lines, Helvetica Bold, left-aligned at `x`, each with its baseline. */
  name: { x: number; size: number; lineHeight: number; width: number; lines: { text: string; baseline: number }[] }
  /** With `nameOverflow: 'continue'`, the name's lines after `nameMaxLines` (empty otherwise). */
  nameRest: string[]
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function validSize(logo: DocumentBrandRowInput['logo']): { width: number; height: number } | null {
  if (!logo) return null
  const width = Number(logo.width)
  const height = Number(logo.height)
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? { width, height } : null
}

/** The logo's drawn size inside the brand row: fitted whole within the maximum width and height (scaled up or down). */
export function documentBrandLogoSize(logo: { width: number; height: number } | null | undefined): { w: number; h: number } | null {
  const size = validSize(logo)
  if (!size) return null
  const maxW = DOCUMENT_BRAND_HEADER.logoMaxWidth
  const maxH = DOCUMENT_BRAND_HEADER.logoMaxHeight
  const scale = Math.min(maxW / size.width, maxH / size.height)
  return { w: round(size.width * scale), h: round(size.height * scale) }
}

/** The initials badge's letters: the first letter of the first two words of the company name. */
export function documentBrandInitials(name: unknown, drawsAllLetters = false): string {
  return siteAuditReportText(
    String(name ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => (siteAuditGraphemes(part)[0] ?? '').toUpperCase())
      .join(''),
    drawsAllLetters
  )
}

/** The brand row: the logo (or badge) and the company name on one line, vertically centred, hugging `right`. */
export function documentBrandRow(input: DocumentBrandRowInput): DocumentBrandRow {
  const H = DOCUMENT_BRAND_HEADER
  const pad = Math.max(0, Number(input.logoPadding) || 0)
  const size = Number(input.nameSize) > 0 ? Number(input.nameSize) : H.nameSize
  const lineHeight = Number(input.nameLineHeight) > 0 ? Number(input.nameLineHeight) : H.nameLineHeight
  const allLetters = input.drawsAllLetters === true
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim()
  const logoSize = documentBrandLogoSize(input.logo)
  const badgeSide = !logoSize && input.initialsBadge ? H.logoMaxHeight : 0
  const slotW = logoSize ? logoSize.w + pad * 2 : badgeSide
  const slotH = logoSize ? logoSize.h + pad * 2 : badgeSide
  const gap = slotW > 0 && name ? H.gap : 0
  const nameMax = Math.max(1, Number(input.maxWidth) - slotW - gap)
  let lines = name ? wrapSiteAuditReportText(name, size, nameMax, true, allLetters) : []
  let nameRest: string[] = []
  if (lines.length > H.nameMaxLines) {
    if (input.nameOverflow === 'continue') {
      nameRest = lines.slice(H.nameMaxLines)
      lines = lines.slice(0, H.nameMaxLines)
    } else {
      const kept = lines.slice(0, H.nameMaxLines - 1)
      const rest = lines.slice(H.nameMaxLines - 1).join(' ')
      lines = [...kept, siteAuditReportFitLine(rest, size, nameMax, true, allLetters)]
    }
  }
  const nameW = lines.reduce((widest, line) => Math.max(widest, siteAuditReportTextWidth(line, size, true)), 0)
  const width = round(slotW + gap + nameW)
  const x = round(input.right - width)
  const textH = lines.length * lineHeight
  const height = round(Math.max(slotH, textH))
  const middle = input.y + height / 2
  const firstCentre = middle - ((lines.length - 1) * lineHeight) / 2
  const capHalf = (size * H.capHeight) / 2
  const slotY = round(input.y + (height - slotH) / 2)
  const tile = logoSize ? { x, y: slotY, w: round(slotW), h: round(slotH) } : null
  const logo = logoSize ? { x: round(x + pad), y: round(slotY + pad), w: logoSize.w, h: logoSize.h } : null
  let badge: DocumentBrandRow['badge'] = null
  if (!logoSize && badgeSide > 0) {
    const initials = documentBrandInitials(name, allLetters)
    const badgeSize = 18
    badge = {
      x,
      y: slotY,
      w: badgeSide,
      h: badgeSide,
      initials,
      size: badgeSize,
      textX: round(x + (badgeSide - siteAuditReportTextWidth(initials, badgeSize, true)) / 2),
      baseline: round(slotY + badgeSide / 2 + (badgeSize * H.capHeight) / 2),
    }
  }
  return {
    x,
    width,
    height,
    logo,
    tile,
    badge,
    name: {
      x: round(x + slotW + gap),
      size,
      lineHeight,
      width: round(nameW),
      lines: lines.map((text, index) => ({ text, baseline: round(firstCentre + index * lineHeight + capHalf) })),
    },
    nameRest,
  }
}
