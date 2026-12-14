/**
 * Rulebook 1.124.0 §12 (Android P58): where a person's profile photo is stored and what is written when it changes.
 * Web and iOS already did the same (web `profilePhotoPath` / Settings, iOS `uploadUserProfilePhoto` /
 * `updateUserProfilePhotoURL`); this is the one copy. The photo itself is checked with `uploadAllowed('profile_photo')`
 * (§24: a photo, 2 MB after it is redrawn).
 */

/** The fixed object name: a new photo replaces the old one (§24; soft delete keeps the old copy). */
export const PROFILE_PHOTO_OBJECT_NAME = 'profile.jpg'
export const PROFILE_PHOTO_TOO_LARGE_MESSAGE = 'Profile photo is too large. It must be 2 MB or smaller.'
export const PROFILE_PHOTO_PROCESS_FAILED_MESSAGE = 'Failed to process image'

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
