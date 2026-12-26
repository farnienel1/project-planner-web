/**
 * The toolbox talk PDF: the rulebook's page (`toolboxTalkPdfLayout`, point 151), drawn by the same code as the site audit
 * report. Only the signature pictures are read here.
 */
import { PDFDocument } from 'pdf-lib'
import { toolboxTalkPdfLayout, toolboxTalkPdfSignatureRef } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { stripPngDataUrl } from '@/lib/signature/signatureImage'
import { renderSiteAuditReportPdf, type SiteAuditReportImage } from '@/lib/siteAudit/siteAuditReportPdf'
import type { HSToolboxIssue, HSToolboxSignature, HSToolboxTalk, User } from '@/types'

export {
  customTalkDownloadName,
  downloadPdfFile,
  downloadRemoteFile,
  isCustomUploadedTalk,
  pdfText,
  toolboxTalkPdfFilename,
} from '@/lib/healthSafety/toolboxTalkFiles'

export type ToolboxTalkPdfInput = {
  talk: HSToolboxTalk
  issue?: HSToolboxIssue | null
  signatures?: HSToolboxSignature[]
  users?: User[]
  projectLabel?: string
  /** The organisation's; missing = the open company's. */
  timeZone?: string | null
}

/** A stored signature (PNG as base64) with its size in pixels, or null when it cannot be drawn: the page then has a line. */
async function signaturePicture(value: string | undefined, scratch: PDFDocument): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  const raw = stripPngDataUrl(value || '').trim()
  if (!raw) return null
  try {
    const bytes = Uint8Array.from(atob(raw), (char) => char.charCodeAt(0))
    const { width, height } = await scratch.embedPng(bytes)
    return { bytes, width, height }
  } catch {
    return null
  }
}

export async function buildToolboxTalkPdf(input: ToolboxTalkPdfInput): Promise<Uint8Array> {
  const images: Record<string, SiteAuditReportImage> = {}
  const signatures: NonNullable<Parameters<typeof toolboxTalkPdfLayout>[0]['signatures']>[number][] = []
  const scratch = await PDFDocument.create()
  for (const signature of input.signatures ?? []) {
    const picture = await signaturePicture(signature.signatureImageBase64, scratch)
    if (picture) images[toolboxTalkPdfSignatureRef(signature.id)] = { bytes: picture.bytes, format: 'png' }
    signatures.push({
      id: signature.id,
      userId: signature.userId,
      status: signature.status,
      signedAtMs: signature.signedAt?.getTime() ?? null,
      image: picture ? { width: picture.width, height: picture.height } : null,
    })
  }
  const layout = toolboxTalkPdfLayout({
    talk: input.talk,
    issue: input.issue ? { weekCommencingMs: input.issue.weekCommencing.getTime() } : null,
    signatures,
    users: input.users,
    projectLabel: input.projectLabel,
    timeZone: organizationZoneOr(input.timeZone),
    drawsAllLetters: true,
  })
  return renderSiteAuditReportPdf(layout, images)
}
