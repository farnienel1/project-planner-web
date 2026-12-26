/**
 * Rulebook 1.141.0 §24 (Android P111 b): where a company logo is stored and what is written when it changes. Web
 * (`companyLogoPath`) and iOS (`uploadOrganizationLogoFile`, `uploadOrganizationLogo`) already did the same; this is
 * the one copy. The file itself is checked with `uploadAllowed('company_logo')` (§24: a photo or PDF, 5 MB).
 */

import { storedFileObjectName } from './storedFiles'
import { safeExternalUrl, uploadFileExtension } from './uploadPolicy'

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

/**
 * 1.196.0 (Android P530 a): the words of the company logo, as the website shows them on Organisation → Company details
 * and in the setup of a new company. A file that is refused says `uploadAllowed`'s own sentence, never one of these.
 */
export const COMPANY_LOGO_COPY = {
  title: 'Company logo',
  upload: 'Upload logo',
  /** In place of `remove` while a file was picked and not saved yet: the saved logo comes back. */
  clearSelection: 'Clear selection',
  remove: 'Remove logo',
  footer: 'JPEG, PNG or PDF up to 5 MB. Shown on Home and the Site Audit report header.',
  /** A picked file that cannot be opened. */
  unreadable: 'Could not load this file. Try a JPEG or PNG image.',
  /** A picked file that was opened but cannot be drawn. */
  previewFailed: 'Could not load image preview.',
  /** The upload or the save failed and the failure has no sentence of its own. */
  saveFailed: 'Could not save company details.',
} as const

/** The iPhone's words inside the logo box, for the phones. The website draws a logo as a picture whatever it is. */
export const COMPANY_LOGO_BOX_COPY = { pdf: 'PDF logo', failed: "Couldn't load" } as const

export type CompanyLogoBox = { kind: 'empty' | 'picture' | 'pdf' | 'failed'; text: string }

/**
 * What the phones show in the logo box for the stored `companyLogoURL`: `empty` for no address or one that is not safe
 * to open (`safeExternalUrl`), `pdf` for a file whose path ends in `.pdf` (what follows `?` or `#` is not read), and for
 * any other file `picture`, or `failed` once the app could not load it. `text` is '' without words.
 */
export function companyLogoBox(input: { url?: unknown; loadFailed?: boolean | null } | null | undefined): CompanyLogoBox {
  const url = safeExternalUrl(input?.url)
  if (!url) return { kind: 'empty', text: '' }
  let path = url.replace(/[?#].*$/, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    // A stray "%": the path is read as it is stored.
  }
  if (path.toLowerCase().endsWith('.pdf')) return { kind: 'pdf', text: COMPANY_LOGO_BOX_COPY.pdf }
  return input?.loadFailed === true ? { kind: 'failed', text: COMPANY_LOGO_BOX_COPY.failed } : { kind: 'picture', text: '' }
}
