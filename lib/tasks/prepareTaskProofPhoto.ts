/**
 * Rulebook §34 (owner, 26 Dec): a task's proof photo carries the stamp of a claim photo (`claimEvidencePhotoStampText`),
 * the day and clock of the company's time zone at the moment the photo was added, and says so: "Added 26 Dec 2026, 14:00"
 * (a browser does not say when a photo was taken). Drawn by `prepareClaimEvidencePhoto`,
 * so size, look and location data are those of a claim photo. A photo the browser cannot redraw is uploaded as it was
 * before, without a stamp. Other files of a task are not stamped.
 */
import { prepareClaimEvidencePhoto } from '@/lib/claims/prepareClaimEvidencePhoto'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import { UploadRefusedError } from '@/lib/security/uploadGuard'
import { uploadLimitError, uploadPickError } from '@/lib/security/uploadLimits'

export async function prepareTaskProofPhoto(
  file: File,
  timeZone: string,
  addedAt: Date
): Promise<{ file: File; error: string | null }> {
  const refused = uploadPickError(file, 'work')
  if (refused) return { file, error: refused }
  try {
    const stamped = await prepareClaimEvidencePhoto(file, timeZone, addedAt, { added: true })
    if (stamped === file) return await prepareClientUpload(file, 'work')
    const photo = new File([stamped], 'photo.jpg', { type: stamped.type, lastModified: stamped.lastModified })
    return { file: photo, error: uploadLimitError(photo, 'work') }
  } catch (error) {
    if (error instanceof UploadRefusedError) return { file, error: error.message }
    throw error
  }
}
