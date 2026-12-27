import { plainErrorMessage } from '@/lib/errors/plainError'
import { prepareAuditPhoto } from '@/lib/siteAudit/prepareAuditPhoto'
import { uploadLimitError, uploadPickError } from '@/lib/security/uploadLimits'

export type PickedSiteAuditPhoto = { file: File; takenAt: Date; previewUrl: string }

/** One picked photo made ready for a site audit, new or saved: an image, within the size limit, stamped with its time. Throws what to say. */
async function pickSiteAuditPhoto(file: File, timeZone: string): Promise<PickedSiteAuditPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo. PDF and other documents cannot be added as an audit image.')
  const sizeError = uploadPickError(file, 'siteAudit')
  if (sizeError) throw new Error(sizeError)
  const prepared = await prepareAuditPhoto(file, timeZone)
  const afterError = uploadLimitError(prepared.file, 'siteAudit')
  if (afterError) throw new Error(afterError)
  return prepared
}

/** Several picked photos: the ones that can be used, in the order picked, and what to say about the first that cannot. */
export async function pickSiteAuditPhotos(
  files: Iterable<File>,
  timeZone: string,
  pick: (file: File, timeZone: string) => Promise<PickedSiteAuditPhoto> = pickSiteAuditPhoto
): Promise<{ photos: PickedSiteAuditPhoto[]; error: string | null }> {
  // The browser's own list empties as soon as the page clears its file box, so it is copied before the first wait.
  const picked = [...files]
  const photos: PickedSiteAuditPhoto[] = []
  let error: string | null = null
  for (const file of picked) {
    try {
      photos.push(await pick(file, timeZone))
    } catch (reason: unknown) {
      error ??= plainErrorMessage(reason, 'Could not prepare those photos.')
    }
  }
  return { photos, error }
}
