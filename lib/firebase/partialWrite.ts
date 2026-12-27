import { deleteField, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc, type DocumentReference, type DocumentSnapshot } from 'firebase/firestore'
import type { DocumentWriteFields } from '@/lib/canonical/peopleDocuments'
import { writeMetadataFields } from '@/lib/canonical/writeMetadata'
import { EDIT_OF_MISSING_DOCUMENT_MESSAGE } from '@/lib/canonical/liveSources'
import { browserOnlineForChecks } from '@/lib/onlineStatus'

/**
 * Web glue for the rulebook partial-write helpers (`documentWriteFields`, `jobWriteFields`, `bookingUpdateWriteFields`,
 * `subcontractorBookingWriteFields`, `operativeRowWriteFields`,
 * `managerRowWriteFields`, `clientWriteFields`, `subcontractorWriteFields`; rulebook §1 "Partial writes only").
 * The rulebook decides which fields change; this file only turns the result into one Firestore call.
 */

function sentinelKind(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const name = (value as { _methodName?: unknown })._methodName
  return typeof name === 'string' ? name : null
}

/** A web payload for the rulebook: `deleteField()` → null (remove), other SDK sentinels left out. */
export function plainWritePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    const kind = sentinelKind(value)
    if (kind === 'deleteField') out[key] = null
    else if (!kind) out[key] = value
  }
  return out
}

/**
 * A create payload: every `deleteField()` left out (nothing to remove on a new document, and Firestore refuses the
 * sentinel in a `setDoc` without merge); every other value and SDK sentinel (e.g. `serverTimestamp()`) kept.
 * The shared serializers (`serializeManagerSiteBooking`, `serializeBooking`) mark empty optional fields for removal so
 * edits can clear them; a create must pass its payload through this (bug 6 Nov: an admin booking themself from Daily
 * Overview failed with "deleteField() cannot be used with set()" since the 1.20.2 plain create).
 */
export function createWritePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    if (sentinelKind(value) === 'deleteField') continue
    out[key] = value
  }
  return out
}

/** The Firestore update map for a rulebook write: `set` plus a delete for each `remove`. */
export function firestoreUpdateFields(write: DocumentWriteFields): Record<string, unknown> {
  const out: Record<string, unknown> = { ...write.set }
  for (const key of write.remove) out[key] = deleteField()
  return out
}

/** The document as it is stored once `write` has been made on it, for the row a screen shows straight after a save. */
export function documentAfterWrite(before: Record<string, unknown> | null, write: DocumentWriteFields): Record<string, unknown> {
  const out: Record<string, unknown> = { ...before, ...write.set }
  for (const key of write.remove) delete out[key]
  return out
}

/** The base an edit is diffed against: the editor's loaded copy when given, else the stored copy. */
export function changeBase(
  base: Record<string, unknown> | null | undefined,
  stored: Record<string, unknown>
): Record<string, unknown> {
  if (!base) return stored
  const plain = plainWritePayload(base)
  delete plain.updatedAt
  return plain
}

/**
 * Fields that go together (rulebook §1), when the opened copy had one of them empty: a field this edit empties goes off
 * the stored copy as well. A Full day opened without times, set by a colleague to 10:00 to 16:00 a moment ago and now
 * saved here with its break removed, would else keep the colleague's times under this person's Full day.
 */
export function clearedWithGroup(
  write: DocumentWriteFields,
  next: Record<string, unknown>,
  stored: Record<string, unknown>,
  together: readonly string[] | undefined
): DocumentWriteFields {
  if (!together?.some((key) => key in write.set || write.remove.includes(key))) return write
  const emptied = together.filter((key) => next[key] === null && stored[key] != null && !write.remove.includes(key))
  return emptied.length === 0 ? write : { ...write, remove: [...write.remove, ...emptied] }
}

/** What a window says when its save or delete was refused: the app's own sentence, never the database's. */
export function refusedWriteMessage(error: unknown, fallback: string): string {
  if (error instanceof MissingDocumentError) return error.message
  return error instanceof Error && !('code' in error) && error.message ? error.message : fallback
}

/** The document an edit was aimed at is gone (deleted elsewhere); the edit is not turned into a create. */
export class MissingDocumentError extends Error {
  readonly code = 'not-found'
  readonly path: string
  constructor(path: string) {
    // Rulebook 1.9.0 `editOfMissingDocumentIsRefused` / `EDIT_OF_MISSING_DOCUMENT_MESSAGE`.
    super(EDIT_OF_MISSING_DOCUMENT_MESSAGE)
    this.name = 'MissingDocumentError'
    this.path = path
  }
}

/**
 * Save a document as a partial update: ask the rulebook helper what changed, write only that (plus `updatedAt`
 * and write metadata). A missing document is created from the payload. Returns whether anything was written.
 *
 * `base` is the copy the editor opened with (serialized like `payload`). When given, the change is diffed against
 * it — the fields this editor changed — never against a fresh server read, so a field changed on another device
 * after the editor opened (and untouched here) is not written back (rulebook §1 "Never re-save what you didn't
 * change", as `timesheetChangedFields` does for timesheets). Without `base`, the stored copy is the base.
 *
 * `atomic`: the read and the write are one transaction, for a save that lays a list over the stored one (contacts, a
 * task's photos): a colleague's save landing between the two is read again, never written over. Offline there are no
 * transactions, so the save is queued as every other one is.
 */
export async function savePartialDocument(
  ref: DocumentReference,
  payload: Record<string, unknown>,
  writeFields: (before: Record<string, unknown> | null, next: Record<string, unknown>) => DocumentWriteFields,
  options?: {
    userId?: string | null
    /** `refuse`: an edit of a document that no longer exists throws `MissingDocumentError` instead of creating it. */
    missing?: 'create' | 'refuse'
    /** The copy the editor loaded, serialized like `payload`. */
    base?: Record<string, unknown> | null
    /** Fields that go together, for `clearedWithGroup`. */
    together?: readonly string[]
    /** Read and write as one transaction. */
    atomic?: boolean
  }
): Promise<boolean> {
  const metadata = writeMetadataFields(options?.userId, 'web')
  const next = plainWritePayload(payload)
  delete next.updatedAt
  const planned = (snap: DocumentSnapshot): { create?: Record<string, unknown>; update?: Record<string, unknown> } => {
    if (!snap.exists()) {
      if (options?.missing === 'refuse') throw new MissingDocumentError(ref.path)
      const create = writeFields(null, next)
      return { create: { ...create.set, updatedAt: serverTimestamp(), ...(metadata ?? {}) } }
    }
    const stored = snap.data() as Record<string, unknown>
    const write = clearedWithGroup(writeFields(changeBase(options?.base, stored), next), next, stored, options?.together)
    if (Object.keys(write.set).length === 0 && write.remove.length === 0) return {}
    return { update: { ...firestoreUpdateFields(write), updatedAt: serverTimestamp(), ...(metadata ?? {}) } }
  }
  if (options?.atomic && browserOnlineForChecks(typeof navigator === 'undefined' ? undefined : navigator.onLine)) {
    try {
      return await runTransaction(ref.firestore, async (transaction) => {
        const { create, update } = planned(await transaction.get(ref))
        if (create) transaction.set(ref, create)
        if (update) transaction.update(ref, update)
        return Boolean(create || update)
      })
    } catch (error) {
      // No connection, or one too slow for a transaction: the plain read and write below, which wait for it.
      if (!['unavailable', 'deadline-exceeded'].includes(String((error as { code?: unknown } | null)?.code))) throw error
    }
  }
  const { create, update } = planned(await getDoc(ref))
  if (create) await setDoc(ref, create)
  if (update) await updateDoc(ref, update)
  return Boolean(create || update)
}

/**
 * `savePartialDocument` into a batch (rulebook 1.31.0 §11: Edit User saves every document in one batch). Reads the
 * stored copy now and adds the partial update (or the create) to `batch`; nothing is written until the batch commits.
 * Returns whether a write was added.
 */
export async function addPartialDocumentToBatch(
  batch: { set: (ref: DocumentReference, data: Record<string, unknown>) => unknown; update: (ref: DocumentReference, data: Record<string, unknown>) => unknown },
  ref: DocumentReference,
  payload: Record<string, unknown>,
  writeFields: (before: Record<string, unknown> | null, next: Record<string, unknown>) => DocumentWriteFields,
  options?: { userId?: string | null; base?: Record<string, unknown> | null; together?: readonly string[] }
): Promise<boolean> {
  const metadata = writeMetadataFields(options?.userId, 'web')
  const snap = await getDoc(ref)
  const next = plainWritePayload(payload)
  delete next.updatedAt
  if (!snap.exists()) {
    const create = writeFields(null, next)
    batch.set(ref, { ...create.set, updatedAt: serverTimestamp(), ...(metadata ?? {}) })
    return true
  }
  const stored = snap.data() as Record<string, unknown>
  const write = clearedWithGroup(writeFields(changeBase(options?.base, stored), next), next, stored, options?.together)
  if (Object.keys(write.set).length === 0 && write.remove.length === 0) return false
  batch.update(ref, { ...firestoreUpdateFields(write), updatedAt: serverTimestamp(), ...(metadata ?? {}) })
  return true
}
