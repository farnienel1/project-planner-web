import { SITE_AUDIT_PHOTO_SPEC, siteAuditPhotoStampText } from '@/lib/canonical/siteAuditPhotos'
import { withoutPhotoPlace } from '@/lib/security/photoPlace'
import { assertBitmapPreparable, assertPhotoPreparable } from '@/lib/security/uploadGuard'

/** Fit the capture stamp inside the photo. A 13px line overflows a small image. */
export function auditPhotoStampLayout(
  width: number,
  height: number,
  stamp: string
): { bar: number; fontSize: number; lines: string[] } {
  const pad = 8
  const maxText = Math.max(4, width - pad * 2)
  const datePart = stamp.split(',')[0]?.trim() || stamp
  const timePart = stamp.slice(datePart.length).replace(/^,\s*/, '').trim()
  const options = timePart ? [[stamp], [datePart, timePart]] : [[stamp]]
  for (const lines of options) {
    const longest = Math.max(...lines.map((line) => line.length), 1)
    const fitted = Math.floor(maxText / (longest * 0.62))
    const fontSize = Math.min(14, fitted)
    if (fontSize < 8) continue
    const bar = Math.min(height, Math.max(fontSize * lines.length + pad, 18))
    return { bar, fontSize, lines }
  }
  const lines = timePart ? [datePart, timePart] : [stamp]
  return { bar: Math.min(height, 18 * lines.length), fontSize: 8, lines }
}

/** A photo the browser cannot redraw: as it was picked, without the place it was taken. */
async function asPicked(picked: File, takenAt: Date) {
  const file = await withoutPhotoPlace(picked)
  return { file, takenAt, previewUrl: URL.createObjectURL(file) }
}

/** iOS stamps each site-audit photo too; the size, quality and date are the rulebook's (`SITE_AUDIT_PHOTO_SPEC`, `siteAuditPhotoStampText`). */
export async function prepareAuditPhoto(
  file: File,
  timeZone: string,
  takenAt = new Date()
): Promise<{ file: File; takenAt: Date; previewUrl: string }> {
  const stamp = siteAuditPhotoStampText(takenAt.getTime(), timeZone)
  // 1.50.0 review L4: over 40 MB or 50 megapixels is refused before it is decoded (UploadRefusedError).
  await assertPhotoPreparable(file)
  try {
    const bitmap = await createImageBitmap(file)
    try {
      assertBitmapPreparable(bitmap.width, bitmap.height)
    } catch (refused) {
      bitmap.close()
      throw refused
    }
    const scale = Math.min(1, SITE_AUDIT_PHOTO_SPEC.maxLongEdge / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close()
      return asPicked(file, takenAt)
    }
    // JPEG has no transparency: fill white first so a transparent PNG / WebP does not turn black (review L5).
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const layout = auditPhotoStampLayout(width, height, stamp)
    context.fillStyle = 'rgba(8, 16, 32, 0.72)'
    context.fillRect(0, height - layout.bar, width, layout.bar)
    context.fillStyle = '#ffffff'
    context.font = `600 ${layout.fontSize}px sans-serif`
    layout.lines.forEach((line, index) => {
      const y = height - layout.bar + 4 + layout.fontSize * (index + 1)
      context.fillText(line, 8, y)
    })
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', SITE_AUDIT_PHOTO_SPEC.quality))
    if (!blob) return asPicked(file, takenAt)
    const base = file.name.replace(/\.[^.]+$/, '') || 'photo'
    const stamped = new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: takenAt.getTime() })
    return { file: stamped, takenAt, previewUrl: URL.createObjectURL(stamped) }
  } catch (error) {
    if (error instanceof Error && error.name === 'UploadRefusedError') throw error
    return asPicked(file, takenAt)
  }
}
