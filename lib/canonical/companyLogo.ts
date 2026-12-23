/**
 * Rulebook 1.141.0 §24 (Android P111 b): where a company logo is stored and what is written when it changes. Web
 * (`companyLogoPath`) and iOS (`uploadOrganizationLogoFile`, `uploadOrganizationLogo`) already did the same; this is
 * the one copy. The file itself is checked with `uploadAllowed('company_logo')` (§24: a photo or PDF, 5 MB).
 */

import { storedFileObjectName } from './storedFiles'
import { uploadFileExtension } from './uploadPolicy'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * `organizations/{orgId}/branding/company_logo/{uid}_{nowMs}.{ext}`: a new object for every upload, so the logo it
 * replaces stays in Storage. `uid` is the signed-in account's Auth uid and `fileName` the file to be uploaded (only
 * its extension is used). '' when there is no organisation, when its id cannot be one folder (`.`, `..` or a slash), or when the uid or time cannot name an object.
 */
export function companyLogoStoragePath(input: { organizationId: unknown; uid: unknown; fileName?: unknown; nowMs: unknown }): string {
  const org = text(input?.organizationId)
  if (!org || org === '.' || org === '..' || org.includes('/') || typeof input.nowMs !== 'number') return ''
  const name = storedFileObjectName({ uid: text(input.uid), unixMs: input.nowMs, extension: uploadFileExtension(text(input.fileName)) })
  return name ? `organizations/${org}/branding/company_logo/${name}` : ''
}

/**
 * The `organizations/{orgId}` partial update for the logo alone: `companyLogoURL` (the download URL, trimmed), or its
 * removal for a blank URL, with `updatedAt` the server time and write metadata. A Company details save writes the same
 * field with the rest (`companyDetailsWriteFields`).
 */
export function companyLogoWriteFields(url: unknown): {
  set: Record<string, unknown>
  remove: string[]
  serverTimeFields: string[]
  withWriteMetadata: true
} {
  const value = text(url)
  return {
    set: value ? { companyLogoURL: value } : {},
    remove: value ? [] : ['companyLogoURL'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}
