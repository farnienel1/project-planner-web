/**
 * Reads and writes users/{uid}/private/taxIds. Who may see them, the masking,
 * and the legacy fallback come from lib/canonical/sensitiveProfile.ts.
 */

import { deleteDoc, deleteField, doc, getDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import {
  resolveSensitiveProfile,
  sensitiveProfileChangeFields,
  sensitiveProfileDocPath,
  sensitiveProfileWriteFields,
  type SensitiveProfile,
} from '@/lib/canonical'

/** Private document first, then any value still on the users document. */
export async function loadTaxIds(
  userId: string,
  legacyUser?: { utrNumber?: string | null; vatNumber?: string | null } | null
): Promise<SensitiveProfile> {
  const db = getFirebaseDb()
  const snap = await getDoc(doc(db, sensitiveProfileDocPath(userId)))
  return resolveSensitiveProfile({
    privateDoc: snap.exists() ? (snap.data() as Record<string, unknown>) : null,
    legacyUser: legacyUser ?? null,
  })
}

/** The refusal `saveTaxIds` would give, checked before anything is queued (second review of #371); null when valid. */
export function taxIdsValidationError(
  values: { utrNumber?: string | null; vatNumber?: string | null },
  updatedByUserId: string
): string | null {
  const result = sensitiveProfileWriteFields({ ...values, updatedByUserId })
  if (result.ok) return null
  return result.error === 'too_long' ? 'UTR and VAT numbers are 20 characters at most.' : 'Not signed in.'
}

/**
 * Write the private document, then remove any legacy copy from the users document (`stripLegacy: false` for a
 * placeholder that never had one). A number left out of `values` was not touched: it stays as stored now
 * (`sensitiveProfileChangeFields`, read and written as one). Returns the numbers as they then stand.
 */
export async function saveTaxIds(
  userId: string,
  values: { utrNumber?: string | null; vatNumber?: string | null },
  updatedByUserId: string,
  options: { stripLegacy?: boolean } = {}
): Promise<SensitiveProfile> {
  const refused = taxIdsValidationError(values, updatedByUserId)
  if (refused) throw new Error(refused)
  const db = getFirebaseDb()
  const [ref, userRef] = [doc(db, sensitiveProfileDocPath(userId)), doc(db, 'users', userId)]
  const saved = await runTransaction(db, async (transaction) => {
    const stored = await transaction.get(ref)
    const user = stored.exists() || options.stripLegacy === false ? null : await transaction.get(userRef)
    const result = sensitiveProfileChangeFields({
      privateDoc: stored.exists() ? stored.data() : null,
      legacyUser: user?.exists() ? user.data() : null,
      changed: values,
      updatedByUserId,
    })
    if (!result.ok) throw new Error(taxIdsValidationError(values, updatedByUserId) ?? 'Not signed in.')
    transaction.set(ref, { ...result.fields, updatedAt: serverTimestamp() })
    return result.fields
  })
  if (options.stripLegacy !== false) {
    await updateDoc(userRef, { utrNumber: deleteField(), vatNumber: deleteField() }).catch(() => undefined)
  }
  return { utrNumber: saved.utrNumber, vatNumber: saved.vatNumber, source: 'private' }
}

/** Invite completion: copy the placeholder's tax ids to the new account, then remove the placeholder copy. */
export async function moveTaxIds(fromUserId: string, toUserId: string): Promise<void> {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return
  const db = getFirebaseDb()
  const from = doc(db, sensitiveProfileDocPath(fromUserId))
  const snap = await getDoc(from)
  if (!snap.exists()) return
  const resolved = resolveSensitiveProfile({ privateDoc: snap.data() as Record<string, unknown> })
  if (resolved.utrNumber || resolved.vatNumber) {
    await saveTaxIds(toUserId, resolved, toUserId, { stripLegacy: false })
  }
  await deleteDoc(from).catch(() => undefined)
}

export async function deleteTaxIds(userId: string): Promise<void> {
  await deleteDoc(doc(getFirebaseDb(), sensitiveProfileDocPath(userId))).catch(() => undefined)
}
