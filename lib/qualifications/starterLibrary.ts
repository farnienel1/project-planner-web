import { collection, deleteDoc, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore'
import {
  captureOrganizationContext,
  missingStarterQualificationCodes,
  organizationContextStillCurrent,
} from '@/lib/canonical'
import { db } from '@/lib/firebase/config'
import {
  STARTER_QUALIFICATION_LIBRARY,
  STARTER_QUALIFICATION_LIBRARY_VERSION,
  qualificationLibraryDelete,
  starterQualificationWrites,
} from '@/lib/canonical/starterQualificationLibrary'
import {
  loadOrganisationQualificationLibrary,
  qualificationLibraryFirestoreFields,
  type OrganisationQualificationLibrary,
} from './orgQualificationStorage'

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
): Promise<OrganisationQualificationLibrary> {
  const captured = captureOrganizationContext()
  const existing = await loadOrganisationQualificationLibrary(organizationId, options)
  if (!organizationContextStillCurrent(organizationId, captured)) return existing
  const missing = missingStarterQualificationCodes(
    existing.documentIds,
    STARTER_QUALIFICATION_LIBRARY.map((row) => row.code)
  )
  if (missing.length === 0) return existing
  try {
    await seedStarterQualificationLibrary({ organizationId })
  } catch {
    return existing
  }
  if (!organizationContextStillCurrent(organizationId, captured)) return existing
  return loadOrganisationQualificationLibrary(organizationId, options)
}

/** Deletes a library entry; a ready-made one leaves a mark so it stays deleted (`qualificationLibraryDelete`). */
export async function deleteOrganisationQualification(organizationId: string, entry: { id: string; name: string }): Promise<void> {
  const plan = qualificationLibraryDelete({ documentId: entry.id, name: entry.name, nowMs: Date.now() })
  const ref = doc(db, 'organizations', organizationId, 'qualifications', plan.documentId)
  if (plan.write) await setDoc(ref, qualificationLibraryFirestoreFields(plan.write))
  else await deleteDoc(ref)
}
