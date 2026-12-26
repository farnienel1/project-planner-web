import { loadExportModule } from '@/lib/pdf/loadExportModule'
import { storedFileBytes } from '@/lib/payeClaims/payeClaimsData'

/** A stored photo of a personal audit as its PDF takes it (`SITE_AUDIT_PDF_PHOTO_SPEC`). */
export async function personalAuditPdfPhotoBytes(path: string): Promise<Uint8Array> {
  const bytes = await storedFileBytes(path)
  const { personalAuditPdfPhoto } = await loadExportModule(() => import('@/lib/siteAudit/siteAuditPdf'))
  return personalAuditPdfPhoto(bytes)
}
