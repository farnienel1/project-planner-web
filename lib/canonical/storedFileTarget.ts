/**
 * Rulebook §24 (Android P78): how to open a stored file reference (health & safety documents, uploaded toolbox talks,
 * deadline attachments). Moved from the website (`lib/healthSafety/storedFile.ts`); the iPhone's
 * `StoredFileTarget.target(for:)` opens the same links the same way, except a plain `http://` one that has its token or is on
 * `storage.googleapis.com`: that is no file there (question for the owner).
 *
 * - `url`: a Firebase download URL that already carries its access token, or any other link `safeExternalUrl` accepts:
 *   open it as is.
 * - `storage`: a Storage object path — from a `gs://` URL (what iOS stores when `downloadURL()` fails after the
 *   upload), a bare `organizations/...` path, or a Firebase download URL without a token. The app asks Storage for
 *   a fresh download URL (the signed-in member's read rule) before opening it.
 * - null: nothing that can be opened (blank, a `file://` path from a device, or an unknown scheme).
 */
import { fileReportStoragePath } from './fileReports'
import { safeExternalUrl } from './uploadPolicy'

export type StoredFileTarget = { kind: 'url'; url: string } | { kind: 'storage'; path: string }

export function storedFileTarget(fileRef: string | null | undefined): StoredFileTarget | null {
  const raw = typeof fileRef === 'string' ? fileRef.trim() : ''
  if (!raw) return null
  // Rulebook 1.50.0 §24: only an http(s) URL is ever opened as a link (`safeExternalUrl`).
  const safe = safeExternalUrl(raw)
  if (safe) {
    const firebaseObject = /\/v0\/b\/[^/]+\/o\/[^?#]+/.test(raw)
    if (firebaseObject && !/[?&]token=/.test(raw)) {
      const path = fileReportStoragePath(raw)
      if (path) return { kind: 'storage', path }
    }
    return { kind: 'url', url: safe }
  }
  const path = fileReportStoragePath(raw)
  return path ? { kind: 'storage', path } : null
}
