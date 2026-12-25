import { collection, doc, getDocs, writeBatch } from 'firebase/firestore'
import {
  captureOrganizationContext,
  missingStarterQualificationCodes,
  organizationContextStillCurrent,
} from '@/lib/canonical'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import {
  STARTER_QUALIFICATION_LIBRARY,
  STARTER_QUALIFICATION_LIBRARY_VERSION,
  starterQualificationWrites,
} from '@/lib/canonical/starterQualificationLibrary'
import { loadOrganisationQualifications, qualificationLibraryFirestoreFields } from './orgQualificationStorage'
import type { Qualification } from '@/types'

export { STARTER_QUALIFICATION_LIBRARY_VERSION }
const SEED_BATCH_SIZE = 400

/**
 * Writes missing starter library rows (`starterQualificationWrites`) into organizations/{orgId}/qualifications.
 * Merges by document id (library code). Never delete-all + rewrite.
 * A custom or guided-setup row must not block the library.
 * Failures must not block org create.
 */
export async function seedStarterQualificationLibrary(input: {
  organizationId: string
}): Promise<{ seeded: number; skipped: boolean }> {
  const db = getFirebaseDb()
  const ref = collection(db, 'organizations', input.organizationId, 'qualifications')
  const existing = await getDocs(ref)
  const missing = starterQualificationWrites({
    existingDocumentIds: existing.docs.map((entry) => entry.id),
    nowMs: Date.now(),
  })
  if (missing.length === 0) return { seeded: 0, skipped: true }

  for (let i = 0; i < missing.length; i += SEED_BATCH_SIZE) {
    const batch = writeBatch(db)
    for (const write of missing.slice(i, i + SEED_BATCH_SIZE)) {
      batch.set(
        doc(db, 'organizations', input.organizationId, 'qualifications', write.documentId),
        qualificationLibraryFirestoreFields(write)
      )
    }
    await batch.commit()
  }
  return { seeded: missing.length, skipped: false }
}

/**
 * Load org templates, merging any missing starter library codes.
 * Call this before restoring names from assignments so those rows cannot block the seed.
 */
export async function loadOrganisationQualificationsEnsuringStarter(
  organizationId: string,
  options?: { fromServer?: boolean }
): Promise<Qualification[]> {
  const captured = captureOrganizationContext()
  const existing = await loadOrganisationQualifications(organizationId, options)
  if (!organizationContextStillCurrent(organizationId, captured)) return existing
  const missing = missingStarterQualificationCodes(
    existing.map((row) => row.id),
    STARTER_QUALIFICATION_LIBRARY.map((row) => row.code)
  )
  if (missing.length === 0) return existing
  try {
    await seedStarterQualificationLibrary({ organizationId })
  } catch {
    return existing
  }
  if (!organizationContextStillCurrent(organizationId, captured)) return existing
  return loadOrganisationQualifications(organizationId, options)
}
