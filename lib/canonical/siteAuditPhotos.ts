/**
 * Rulebook 1.178.0 §29 (Android P131 b, P130 f): the photos of a job's site audit, moved from web and iPhone as they were.
 * In a file of its own, so a page that only prepares a photo does not load the report (`siteAuditReport.ts`).
 */

/**
 * A photo of a job's site audit as it is stored: a JPEG at most `maxLongEdge` px on its long edge, at `quality`. Claim
 * photos have their own (`CLAIM_EVIDENCE_PHOTO_SPEC`). The photos of a personal audit and the date printed on a photo
 * still differ between the website and the iPhone, each as it was; the owner decides.
 */
export const SITE_AUDIT_PHOTO_SPEC = { maxLongEdge: 1280, quality: 0.72 } as const

/**
 * What the PDF buttons say when some of the audit's photos did not load and are grey boxes in the PDF; null when every
 * photo is in it. `photos`: the items that have a photo.
 */
export function siteAuditPhotosNotLoadedText(input: { photos: number; notLoaded: number }): string | null {
  const { photos, notLoaded } = input
  if (!(notLoaded > 0)) return null
  const which = notLoaded === photos ? (photos === 1 ? 'The photo' : `All ${photos} photos`) : `${notLoaded} of ${photos} photos`
  return `The PDF was made, but ${which} could not be loaded and ${notLoaded === 1 ? 'is' : 'are'} shown as grey boxes. Check the connection and try again.`
}
