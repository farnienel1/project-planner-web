/**
 * Rulebook 1.178.0 §29 (Android P131 b, P130 f): the photos of a job's site audit, moved from web and iPhone as they were.
 * In a file of its own, so a page that only prepares a photo does not load the report (`siteAuditReport.ts`).
 */
import { englishInstantStampText } from './englishText'

/**
 * A photo of a site audit as it is stored, a job's or a personal one (the owner's list, 165: one size for both): a JPEG at
 * most `maxLongEdge` px on its long edge, at `quality`, never enlarged, with `siteAuditPhotoStampText` drawn on it. Claim
 * photos have their own (`CLAIM_EVIDENCE_PHOTO_SPEC`).
 */
export const SITE_AUDIT_PHOTO_SPEC = { maxLongEdge: 1280, quality: 0.72 } as const

/**
 * A photo inside a site audit's PDF, a job's or a personal one: a larger one (an older photo) is drawn again at this size;
 * one within it goes in as it is stored.
 */
export const SITE_AUDIT_PDF_PHOTO_SPEC = { maxLongEdge: SITE_AUDIT_PHOTO_SPEC.maxLongEdge, quality: 0.85 } as const

/** The date printed on a site audit photo (P700): "21 Dec 2026, 14:05", the photo's day and clock in the company's time zone. */
export function siteAuditPhotoStampText(takenAtMs: number, timeZone: string): string {
  return englishInstantStampText(new Date(Number(takenAtMs)), timeZone)
}

/** "the photo", "all 3 photos" or "1 of 3 photos", as it stands after "The PDF was made, but". */
const whichPhotos = (count: number, photos: number) =>
  count === photos ? (photos === 1 ? 'the photo' : `all ${photos} photos`) : `${count} of ${photos} photos`
const shownAsGrey = (count: number) => (count === 1 ? 'is shown as a grey box' : 'are shown as grey boxes')

/**
 * What the PDF buttons say when some of the audit's photos did not load and are grey boxes in the PDF; null when every
 * photo is in it. `photos`: the items that have a photo.
 */
export function siteAuditPhotosNotLoadedText(input: { photos: number; notLoaded: number }): string | null {
  const { photos, notLoaded } = input
  if (!(notLoaded > 0)) return null
  return `The PDF was made, but ${whichPhotos(notLoaded, photos)} could not be loaded and ${shownAsGrey(notLoaded)}. Check the connection and try again.`
}

/** `shown`: it can be drawn. `never`: it does not load however often it is asked for. `tryAgain`: the next try can work. */
export type SiteAuditPhotoAnswer = 'shown' | 'never' | 'tryAgain'

/**
 * What the answer to one photo's download means (Android P130 f; the website's rule). `status`: the HTTP status, or null
 * when no answer came (no signal, a time limit). `drawable`: false when the file arrived and this device cannot show it.
 * `never`: the file is missing (404, 410), its address is wrong (400), it is too large (413) or it is no picture. A
 * refusal (401, 403) can pass, so it is `tryAgain`, as is every other answer and none.
 */
export function siteAuditPhotoAnswer(input: { status?: number | null; drawable?: boolean | null }): SiteAuditPhotoAnswer {
  const status = typeof input?.status === 'number' ? input.status : null
  if (status !== null && status >= 200 && status < 300) return input.drawable === false ? 'never' : 'shown'
  return status === 400 || status === 404 || status === 410 || status === 413 ? 'never' : 'tryAgain'
}

/**
 * What is said beside the PDF buttons when some of its photos are grey boxes; null when every photo is in it. The website's
 * two sentences: when none of the missing ones can ever load it says so and does not ask to try again; otherwise
 * `siteAuditPhotosNotLoadedText`. `photosNotDrawn`: every photo that is a grey box; `photosUnreadable`: those of them whose
 * answer was `never`. `device`: what the person holds, for "not a picture this phone can show".
 */
export function siteAuditPdfPhotosNotice(result: {
  photos: number
  photosNotDrawn: number
  photosUnreadable?: number | null
  device?: 'browser' | 'phone' | null
}): string | null {
  if (!(result.photosNotDrawn > 0)) return null
  const unreadable = Math.min(result.photosNotDrawn, Math.max(0, result.photosUnreadable ?? 0))
  if (unreadable === result.photosNotDrawn) {
    const device = result.device === 'phone' ? 'phone' : 'browser'
    return `The PDF was made, but ${whichPhotos(unreadable, result.photos)} could not be read (the file is missing, too large, or not a picture this ${device} can show) and ${shownAsGrey(unreadable)}.`
  }
  return siteAuditPhotosNotLoadedText({ photos: result.photos, notLoaded: result.photosNotDrawn })
}
