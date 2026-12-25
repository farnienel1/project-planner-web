'use client'

/**
 * Rulebook 1.83.0 §31 (web): share links through the server (`/api/compliance/share-links`), and the zip of chosen
 * documents built in the browser from each file's Storage download link (the reader is an admin: only admins can
 * read the objects). Every rule is the rulebook's (`orgComplianceShareRequest`, `orgComplianceShareOutcome`,
 * `orgComplianceZipEntryNames`, `orgComplianceZipFileName`).
 */

import { zipSync } from 'fflate'
import { getDownloadURL, ref } from 'firebase/storage'
import { fetchStoredFile } from '@/lib/firebase/storageFileFetch'
import { storage } from '@/lib/firebase/config'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'
import {
  ORG_COMPLIANCE_ZIP_MAX_BYTES,
  ORG_COMPLIANCE_ZIP_MAX_DOCUMENTS,
  ORG_COMPLIANCE_ZIP_TOO_LARGE_MESSAGE,
  orgComplianceZipEntryNames,
  orgComplianceZipFileName,
  type OrgComplianceEntry,
} from '@/lib/canonical/orgCompliance'
import {
  orgComplianceShareOutcome,
  orgComplianceShareRequest,
  type OrgComplianceCreatedShareLink,
  type OrgComplianceShareLinkRow,
  type OrgComplianceShareRequest,
} from '@/lib/canonical/orgComplianceShareLinks'

/** One request to the server, as `orgComplianceShareRequest` says; a refusal is thrown with its words. */
async function api(request: OrgComplianceShareRequest) {
  const { method, path, body } = orgComplianceShareRequest(request)
  const init = { method, headers: await jsonAuthHeaders(), cache: 'no-store' as const }
  const response = await fetch(path, body ? { ...init, body: JSON.stringify(body) } : init)
  const outcome = orgComplianceShareOutcome(request.route, response.status, await response.json().catch(() => null))
  if (outcome.message) throw new Error(outcome.message)
  return outcome
}

export async function createComplianceShareLink(organizationId: string, documents: string[]): Promise<OrgComplianceCreatedShareLink> {
  return (await api({ route: 'create', organizationId, documents })).link!
}

export async function listComplianceShareLinks(organizationId: string): Promise<OrgComplianceShareLinkRow[]> {
  return (await api({ route: 'list', organizationId })).links!
}

export async function revokeComplianceShareLink(organizationId: string, id: string): Promise<void> {
  await api({ route: 'revoke', organizationId, id })
}

/** Download the chosen documents as one zip. Throws with a message when a file could not be fetched. */
export async function downloadComplianceZip(entries: OrgComplianceEntry[], todayKey: string): Promise<void> {
  if (!storage) throw new Error('File storage is not configured.')
  if (!entries.length) throw new Error('Choose at least one document.')
  if (entries.length > ORG_COMPLIANCE_ZIP_MAX_DOCUMENTS) throw new Error(`Choose up to ${ORG_COMPLIANCE_ZIP_MAX_DOCUMENTS} documents.`)
  const stated = entries.reduce((sum, entry) => sum + (Number(entry.sizeBytes) || 0), 0)
  if (stated > ORG_COMPLIANCE_ZIP_MAX_BYTES) throw new Error(ORG_COMPLIANCE_ZIP_TOO_LARGE_MESSAGE)
  const names = orgComplianceZipEntryNames(entries)
  const files: Record<string, Uint8Array> = {}
  let total = 0
  for (const [index, entry] of entries.entries()) {
    const url = safeExternalUrl(await getDownloadURL(ref(storage, entry.path)))
    if (!url) throw new Error(`${entry.title} could not be opened.`)
    const response = await fetchStoredFile(url)
    if (!response.ok) throw new Error(`${entry.title} could not be downloaded.`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    total += bytes.byteLength
    // The stored sizes may be missing on older entries: check what was really downloaded too.
    if (total > ORG_COMPLIANCE_ZIP_MAX_BYTES) throw new Error(ORG_COMPLIANCE_ZIP_TOO_LARGE_MESSAGE)
    files[names[index]] = bytes
  }
  // Photos and PDFs are already compressed: store them (level 0) so the zip is quick to build.
  const zipped = zipSync(files, { level: 0 })
  const blob = new Blob([zipped as BlobPart], { type: 'application/zip' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = orgComplianceZipFileName(todayKey)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(href), 30_000)
}
