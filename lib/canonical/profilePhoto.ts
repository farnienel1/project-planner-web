/**
 * Rulebook 1.124.0 §12 (Android P58): where a person's profile photo is stored and what is written when it changes.
 * Web and iOS already did the same (web `profilePhotoPath` / Settings, iOS `uploadUserProfilePhoto` /
 * `updateUserProfilePhotoURL`); this is the one copy. The photo itself is checked with `uploadAllowed('profile_photo')`
 * (§24: a photo, 2 MB after it is redrawn).
 */
import { UPLOAD_ALLOWED_TYPES } from './uploadPolicy'

/** The fixed object name: a new photo replaces the old one (§24; soft delete keeps the old copy). */
export const PROFILE_PHOTO_OBJECT_NAME = 'profile.jpg'
export const PROFILE_PHOTO_TOO_LARGE_MESSAGE = 'Profile photo is too large. It must be 2 MB or smaller.'
export const PROFILE_PHOTO_PROCESS_FAILED_MESSAGE = 'Failed to process image'

/** A profile photo as stored, on every app (the owner's list, 165): a square of `side` px, a JPEG (the website at `quality`). */
export const PROFILE_PHOTO_SPEC = { side: 512, quality: 0.86 } as const

/**
 * Android P263: how a phone redraws a profile photo before the upload, from the iPhone (`StorageUploadPolicy`,
 * `uploadUserProfilePhoto`). At most `maxLongEdge` px on the long edge (never enlarged; the website's size since the
 * owner's list, 165, before it 2560), as JPEG at `firstQuality`, then each of `lowerQualities`; still over `targetBytes`:
 * 75% of that size, then 70% of the one before, at most `shrinkSteps` sizes and none under `minLongEdge` px, each at every
 * quality. The first within `targetBytes` is used, else it is
 * refused (`PROFILE_PHOTO_TOO_LARGE_MESSAGE`). Before this the person crops it to a square, on every app (iPhone
 * `ProfileImagePicker`, `allowsEditing`).
 */
export const PROFILE_PHOTO_PHONE_REDRAW = {
  maxLongEdge: PROFILE_PHOTO_SPEC.side,
  targetBytes: UPLOAD_ALLOWED_TYPES.profile_photo.maxBytes,
  firstQuality: 0.82,
  lowerQualities: [0.6, 0.45, 0.3, 0.2, 0.12] as ReadonlyArray<number>,
  firstShrinkFactor: 0.75,
  shrinkFactor: 0.7,
  shrinkSteps: 6,
  minLongEdge: 480,
} as const

/** `organizations/{orgId}/userProfiles/{userId}/profile.jpg`; '' without an organisation or user. */
export function profilePhotoStoragePath(organizationId: unknown, userId: unknown): string {
  const org = typeof organizationId === 'string' ? organizationId.trim() : ''
  const uid = typeof userId === 'string' ? userId.trim() : ''
  if (!org || !uid || org.includes('/') || uid.includes('/')) return ''
  return `organizations/${org}/userProfiles/${uid}/${PROFILE_PHOTO_OBJECT_NAME}`
}

/**
 * The `users/{uid}` partial update after an upload: `profilePhotoURL` (the download URL, trimmed) and
 * `profilePhotoUpdatedAt` the server time (other devices refresh the cached photo), plus write metadata. A blank URL
 * removes the photo (`remove: ['profilePhotoURL']`).
 */
export function profilePhotoWriteFields(url: unknown): {
  set: Record<string, unknown>
  remove: string[]
  serverTimeFields: string[]
  withWriteMetadata: true
} {
  const value = typeof url === 'string' ? url.trim() : ''
  return {
    set: value ? { profilePhotoURL: value } : {},
    remove: value ? [] : ['profilePhotoURL'],
    serverTimeFields: ['profilePhotoUpdatedAt', 'updatedAt'],
    withWriteMetadata: true,
  }
}
