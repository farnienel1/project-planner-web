/**
 * Draws the rulebook's site audit report layout (`siteAuditReportLayout`, rulebook 1.68.0 §29) with pdf-lib. Every
 * op is drawn exactly where the layout puts it, in standard Helvetica (or, for a letter it lacks, in the font of
 * `lib/pdf/pdfLetters.ts`, as wide), so the web PDF matches the iPhone's. This file
 * decides nothing about the report: no wrapping, sizing or page breaks happen here. The toolbox talk PDF
 * (`toolboxTalkPdfLayout`) has the same steps and is drawn here too.
 */
import { PDFDocument, rgb, type PDFImage, type PDFPage } from 'pdf-lib'
import type { SiteAuditReportLayout, SiteAuditReportOp } from '@/lib/canonical'
import { pdfLetters } from '@/lib/pdf/pdfLetters'

export type SiteAuditReportImage = { bytes: Uint8Array; format: 'jpg' | 'png' }

function parts(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [parseInt(value.slice(0, 2), 16) / 255, parseInt(value.slice(2, 4), 16) / 255, parseInt(value.slice(4, 6), 16) / 255]
}
const color = (hex: string) => rgb(...parts(hex))

/** Ops drawn per page, in order (the tests check every op is drawn). */
export type SiteAuditReportDrawLog = { page: number; kind: SiteAuditReportOp['kind']; text?: string }[]

export async function renderSiteAuditReportPdf(
  layout: Pick<SiteAuditReportLayout, 'page' | 'pages'> & { info?: { title: string; author: string; subject: string } },
  images: Readonly<Record<string, SiteAuditReportImage | undefined>>,
  log?: SiteAuditReportDrawLog
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  if (layout.info) {
    pdf.setTitle(layout.info.title)
    pdf.setAuthor(layout.info.author)
    pdf.setSubject(layout.info.subject)
  }
  const letters = await pdfLetters(pdf, layout.pages)
  const embedded = new Map<string, PDFImage | null>()
  const imageFor = async (ref: string): Promise<PDFImage | null> => {
    if (embedded.has(ref)) return embedded.get(ref) ?? null
    const source = images[ref]
    let image: PDFImage | null = null
    if (source) {
      try {
        image = source.format === 'png' ? await pdf.embedPng(source.bytes) : await pdf.embedJpg(source.bytes)
      } catch {
        image = null
      }
    }
    embedded.set(ref, image)
    return image
  }
  const H = layout.page.height
  for (const pageLayout of layout.pages) {
    const page: PDFPage = pdf.addPage([layout.page.width, H])
    for (const op of pageLayout.ops) {
      log?.push({ page: pageLayout.number, kind: op.kind, text: op.kind === 'text' ? op.text : undefined })
      switch (op.kind) {
        case 'rect':
          page.drawRectangle({
            x: op.x,
            y: H - op.y - op.h,
            width: op.w,
            height: op.h,
            color: op.fill ? color(op.fill) : undefined,
            borderColor: op.stroke ? color(op.stroke) : undefined,
            borderWidth: op.stroke ? 1 : 0,
          })
          break
        case 'line':
          page.drawLine({
            start: { x: op.x1, y: H - op.y1 },
            end: { x: op.x2, y: H - op.y2 },
            thickness: op.width,
            color: color(op.color),
            dashArray: op.dash,
          })
          break
        case 'circle':
          page.drawCircle({ x: op.cx, y: H - op.cy, size: op.r, color: color(op.fill) })
          break
        case 'text':
          letters.draw(page, op.text, { x: op.x, y: H - op.baseline, size: op.size, bold: op.bold, color: parts(op.color) })
          break
        case 'image': {
          const image = await imageFor(op.ref)
          if (image) {
            page.drawImage(image, { x: op.x, y: H - op.y - op.h, width: op.w, height: op.h })
          } else {
            // The picture could not be read: a grey box of the same size, so the layout is unchanged.
            page.drawRectangle({ x: op.x, y: H - op.y - op.h, width: op.w, height: op.h, color: color('#EEF0F3') })
          }
          break
        }
      }
    }
  }
  await letters.finish()
  return pdf.save()
}
