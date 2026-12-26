/**
 * Rulebook 1.134.0 (row 12, `CLAIM_EVIDENCE_PHOTO_SPEC`): a claim evidence photo (expenses and price work) is drawn on
 * white (no EXIF / GPS), at most 2560 px on its long edge, with the date-and-time stamp in the organisation zone
 * (`claimEvidencePhotoStampText`) in a dark bar along the bottom, scaled with the photo, then encoded as JPEG trying
 * `claimEvidencePhotoEncodeAttempts` in order until one is at most `targetBytes` (else the smallest). Site audit photos
 * keep `prepareAuditPhoto` (1280 px, 0.72).
 */
import {
  CLAIM_EVIDENCE_PHOTO_SPEC,
  claimEvidencePhotoEncodeAttempts,
  claimEvidencePhotoStampScale,
  claimEvidencePhotoStampText,
} from '@/lib/canonical'
import { withoutPhotoPlace } from '@/lib/security/photoPlace'
import { assertBitmapPreparable, assertPhotoPreparable } from '@/lib/security/uploadGuard'
import { auditPhotoStampLayout } from '@/lib/siteAudit/prepareAuditPhoto'

function drawStamped(bitmap: ImageBitmap, longEdge: number, stamp: string): HTMLCanvasElement | null {
  const longest = Math.max(1, bitmap.width, bitmap.height)
  const scale = Math.min(1, longEdge / longest)
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  // The stamp is laid out as on a 1280 px photo, then drawn `stampScale` times larger.
  const stampScale = claimEvidencePhotoStampScale(Math.max(width, height))
  const layout = auditPhotoStampLayout(width / stampScale, height / stampScale, stamp)
  const bar = Math.min(height, layout.bar * stampScale)
  const fontSize = layout.fontSize * stampScale
  context.fillStyle = 'rgba(8, 16, 32, 0.72)'
  context.fillRect(0, height - bar, width, bar)
  context.fillStyle = '#ffffff'
  context.font = `600 ${fontSize}px sans-serif`
  layout.lines.forEach((line, index) => {
    context.fillText(line, 8 * stampScale, height - bar + 4 * stampScale + fontSize * (index + 1))
  })
  return canvas
}

function jpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

/**
 * The photo to upload as claim evidence. Throws `UploadRefusedError` for a photo over 40 MB or 50 megapixels (checked
 * before it is decoded). A photo the browser cannot redraw is returned as it is, without its place. `added`: the stamp
 * says "Added" (a task's proof photo).
 */
export async function prepareClaimEvidencePhoto(
  file: File,
  timeZone: string,
  takenAt: Date = new Date(),
  options?: { added?: boolean }
): Promise<File> {
  await assertPhotoPreparable(file)
  if (typeof createImageBitmap !== 'function') return withoutPhotoPlace(file)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return withoutPhotoPlace(file)
  }
  try {
    assertBitmapPreparable(bitmap.width, bitmap.height)
    const stamp = claimEvidencePhotoStampText(takenAt.getTime(), timeZone, options)
    let best: Blob | null = null
    let canvas: HTMLCanvasElement | null = null
    let canvasEdge = -1
    for (const attempt of claimEvidencePhotoEncodeAttempts(bitmap.width, bitmap.height)) {
      if (attempt.longEdge !== canvasEdge) {
        canvas = drawStamped(bitmap, attempt.longEdge, stamp)
        canvasEdge = attempt.longEdge
      }
      if (!canvas) return withoutPhotoPlace(file)
      const blob = await jpeg(canvas, attempt.quality)
      if (!blob) continue
      if (!best || blob.size < best.size) best = blob
      if (blob.size <= CLAIM_EVIDENCE_PHOTO_SPEC.targetBytes) {
        best = blob
        break
      }
    }
    if (!best) return withoutPhotoPlace(file)
    const base = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return new File([best], `${base}.jpg`, { type: 'image/jpeg', lastModified: takenAt.getTime() })
  } finally {
    bitmap.close()
  }
}
