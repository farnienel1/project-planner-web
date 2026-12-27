/**
 * Writes for organizations/{orgId}/variations and variationTrackers.
 * Every write recomputes the three counters and stamps updatedAt / updatedByUid.
 */
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  Timestamp,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore'
import { deleteObject, ref } from 'firebase/storage'
import { retainLoadedRows } from '@/lib/staff/rosterRetain'
import { db, storage } from '@/lib/firebase/config'
import { newUuid, sanitizeForFirestore } from '@/lib/firebase/firestoreUtils'
import {
  firestoreSaveFields,
  variationEditWriteFields,
  variationFromFirestore,
  variationFromSaveRow,
  variationSaveRowOf,
  variationToFirestore,
} from '@/lib/variations/variationCodec'
import { listenToDocument, listenToList } from '@/lib/firebase/firstAnswer'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import {
  documentBool,
  editOfMissingDocumentIsRefused,
  parseVariationLogDocument,
  parseVariationTrackerDocument,
  parseVariationTrades,
  VARIATION_TRADES_DOCUMENT_ID,
  variationLogSave,
  variationRenumberWriteFields,
  variationTrackerWriteFields,
  variationTradesWriteFields,
  variationStatusWriteFields,
  variationEvidenceRemovalWriteFields,
  variationCustomLineFields,
  variationLineId,
  variationEvidenceAddWriteFields,
  variationEvidenceKeys,
  variationLabourLineFields,
  variationMaterialLineFields,
  variationRenumberConflict,
  variationRenumberMissingRefusal,
  variationRenumberPlan,
  variationStaleNumberLocks,
  variationNumberChangeWriteFields,
  newVariationRow,
  variationAddedNotices,
  variationNoticeRecipients,
  variationParentIdForms,
  variationCopyDocumentIds,
  variationItemCopyFields,
  variationRenumberCopyWrites,
  variationRenumberedNotices,
  variationRowWithCounters,
  variationRowWithStatus,
  variationStatusChangeFields,
  type VariationSaveFields,
  type VariationNotice,
  variationSubcontractorLineFields,
  VARIATION_RENUMBER_STALE_MESSAGE,
  writeMetadataFields,
} from '@/lib/canonical'
import type { DocumentWriteFields } from '@/lib/canonical/peopleDocuments'
import { documentAfterWrite, firestoreUpdateFields, MissingDocumentError } from '@/lib/firebase/partialWrite'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import { isPermissionDenied } from '@/lib/people/formerPeople'
import type { User } from '@/types'
import {
  type Variation,
  type VariationEvidence,
  type VariationLabourLine,
  type VariationMaterialLine,
  type VariationCustomLine,
  type VariationSubcontractorLine,
  type VariationOrigin,
  type VariationParentType,
  type VariationStatus,
  type VariationTracker,
} from '@/lib/variations/variationModel'
import {
  variationNumberChangeAnswer,
  variationNumberChangeRow,
  variationNumberChangeWrites,
  type VariationNumberChangeAsk,
} from '@/lib/variations/variationNumberChange'
import type { StillWanted } from '@/lib/variations/variationSaveLimit'
import { formatVoNumber, newVariationNumberChoice, nextFreeVoNumber, orderForTrackerEnable } from '@/lib/variations/variationNumbering'
import {
  fallbackItemMaps,
  mergeVariationSources,
} from '@/lib/variations/variationFallback'

export { variationFromFirestore, variationToFirestore } from '@/lib/variations/variationCodec'
export { VariationNumberChangeConfirmError, VariationNumberChangeRefusedError } from '@/lib/variations/variationNumberChange'

function variationsCollection(organizationId: string) {
  if (!db) throw new Error('Firestore is not configured.')
  return collection(db, 'organizations', organizationId, 'variations')
}

function variationRef(organizationId: string, id: string) {
  if (!db) throw new Error('Firestore is not configured.')
  return doc(db, 'organizations', organizationId, 'variations', id)
}

function trackerRef(organizationId: string, parentId: string) {
  if (!db) throw new Error('Firestore is not configured.')
  return doc(db, 'organizations', organizationId, 'variationTrackers', parentId)
}

function settingsDoc(organizationId: string, docId: string) {
  if (!db) throw new Error('Firestore is not configured.')
  return doc(db, 'organizations', organizationId, 'settings', docId)
}

/** `settings/variationItem_{id}`, the copy older iOS builds read (`variationCopyDocumentIds`). */
function itemCopyRef(organizationId: string, variationId: string) {
  return settingsDoc(organizationId, variationCopyDocumentIds({ variationId, parentId: '' }).item)
}

/** `settings/variations_{jobId}`, the job's settings log (`variationCopyDocumentIds`). */
function settingsLogRef(organizationId: string, parentId: string) {
  return settingsDoc(organizationId, variationCopyDocumentIds({ variationId: '', parentId }).log)
}

function variationsFromMaps(rows: Record<string, unknown>[]): Variation[] {
  return rows.map((row) => variationFromFirestore(typeof row.id === 'string' ? row.id : '', row))
}

/**
 * §1 "Job keys" (`variationParentIdForms`): every job id a stored variation of this job may name. iPhone builds before
 * rulebook 1.8.0 filed them under the id in capitals (a derived id for one that is not a UUID). Read only: a new
 * variation always stores the job's own id.
 */
function parentForms(parentId: string): string[] {
  const forms = variationParentIdForms(parentId)
  return forms.length > 0 ? forms : [parentId]
}

/** Every variation of the job in `variations`, whichever form of the job id it was filed under. */
function jobVariationsQuery(organizationId: string, parentId: string) {
  return query(variationsCollection(organizationId), where('parentId', 'in', parentForms(parentId)))
}

/** The job's own rows among the company's `settings/variationItem_{id}` copies. */
function itemCopiesOfJob(docs: ReadonlyArray<{ id: string; data: () => unknown }>, parentId: string): Variation[] {
  const forms = parentForms(parentId)
  return docs.flatMap((entry) => {
    const data = entry.data() as Record<string, unknown>
    if (typeof data.parentId !== 'string' || !forms.includes(data.parentId)) return []
    const rawId = (typeof data.id === 'string' && data.id) || entry.id.replace(/^variationItem_/, '')
    return [variationFromFirestore(rawId, data)]
  })
}

/**
 * The same rows, asked of the server. A page has a listener open on `jobVariationsQuery`, and Firestore answers a
 * second read of exactly that query from the listener's copy, which can be behind; the limit (Firestore's largest)
 * makes it a query of its own. For anything that decides a number.
 */
function jobVariationsServerQuery(organizationId: string, parentId: string) {
  return query(jobVariationsQuery(organizationId, parentId), limit(10_000))
}

/** The job's `variations`, removed ones included. A failed read throws: no number is decided from a partial list. */
async function storedJobVariations(organizationId: string, parentId: string): Promise<Variation[]> {
  const snap = await getDocs(jobVariationsServerQuery(organizationId, parentId))
  return snap.docs.map((entry) => variationFromFirestore(entry.id, entry.data() as Record<string, unknown>))
}

async function readCollectionVariations(organizationId: string, parentId: string): Promise<Variation[]> {
  try {
    return await storedJobVariations(organizationId, parentId)
  } catch {
    return []
  }
}

async function readFallbackVariations(organizationId: string, parentId: string): Promise<Variation[]> {
  try {
    const snap = await getDoc(settingsLogRef(organizationId, parentId))
    if (!snap.exists()) return []
    return variationsFromMaps(fallbackItemMaps(snap.data() as Record<string, unknown>))
  } catch {
    return []
  }
}

async function readItemDocVariations(organizationId: string, parentId: string): Promise<Variation[]> {
  try {
    const snap = await getDocs(
      query(collection(db!, 'organizations', organizationId, 'settings'), where('recordType', '==', 'variationItem'))
    )
    return itemCopiesOfJob(snap.docs, parentId)
  } catch {
    return []
  }
}

type LogParent = Pick<Variation, 'parentId' | 'parentType'>

/**
 * Rulebook 1.146.0 `variationLogSave`, once per entry: each laid over its stored entry (others untouched), entries
 * stored without an id get their `variationLogItemId`. Null when there is nothing to write.
 */
function logWriteFields(
  organizationId: string,
  parent: LogParent,
  stored: Record<string, unknown> | null,
  entries: ReadonlyArray<VariationSaveFields>
): Record<string, unknown> | null {
  let fields: Record<string, unknown> | null = null
  for (const entry of entries) {
    const write = variationLogSave(fields ? { ...(stored ?? {}), ...(fields as Record<string, unknown>) } : stored, entry, {
      parentId: parent.parentId,
      parentType: parent.parentType,
      organizationId,
    })
    if (write) fields = { ...(fields ?? {}), ...firestoreSaveFields(write) }
  }
  return fields ? { ...fields, updatedAt: Timestamp.fromDate(new Date()) } : null
}

/** The log as the transaction read it. */
const logRead = (snap: { exists: () => boolean; data: () => unknown }): Record<string, unknown> | null =>
  snap.exists() ? (snap.data() as Record<string, unknown>) : null

/**
 * Writes the job's log in the transaction that read it (`stored`). Rulebook 1.168.0 (§22): the log is only ever
 * written this way, because it is the one document every save of a job's numbers has in common — two saves at once
 * see each other through it, and a save that rewrote it from an older read would lose the other's entry.
 *
 * `full` (`savingWithLog`): the entries do not fit. Only its `updatedAt` is written, so another save of the job at
 * the same moment still runs again and then reads this one's variation (`rowsSavedSince`).
 */
function writeLogIn(
  transaction: Transaction,
  organizationId: string,
  parent: LogParent,
  stored: Record<string, unknown> | null,
  entries: ReadonlyArray<VariationSaveFields>,
  full = false
): void {
  // Only a stored `updatedAt` is replaced: a new field would not fit either.
  const touch = stored?.updatedAt != null ? { updatedAt: Timestamp.fromDate(new Date()) } : null
  const fields = full ? touch : logWriteFields(organizationId, parent, stored, entries)
  if (!fields) return
  const ref = settingsLogRef(organizationId, parent.parentId)
  if (stored) transaction.update(ref, fields)
  else transaction.set(ref, fields, { merge: true })
}

/**
 * Runs a save that writes the job's log with it. Firestore refuses a document over 1 MiB ("invalid-argument"), and with
 * it the whole transaction: a log that has no room for the entry never stops the variation itself, so the save then
 * runs without the entry (`full`) and the caller says the copy did not update, as for any other failed copy.
 */
async function savingWithLog<T>(save: (full: boolean) => Promise<T>): Promise<{ result: T; logSaved: boolean }> {
  try {
    return { result: await save(false), logSaved: true }
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== 'invalid-argument') throw error
    console.error('[variations] the save was refused with its settings log entry; saving it without', error)
    return { result: await save(true), logSaved: false }
  }
}

/** One entry of a save whose variation is already written (an edit, a status, a removal, evidence). */
async function saveVariationSettingsLog(organizationId: string, parent: LogParent, entry: VariationSaveFields): Promise<void> {
  const ref = settingsLogRef(organizationId, parent.parentId)
  await runTransaction(db!, async (transaction) => {
    writeLogIn(transaction, organizationId, parent, logRead(await transaction.get(ref)), [entry])
  })
}

/**
 * The job's variations that are not among `known` ids: saved by someone else since those were read. Asked inside a
 * transaction once it has read the log (`log`), and again each time it runs again. `variations` is read as well as the
 * log, because an entry can be missing there (a full log, an older app whose copy did not save).
 */
async function rowsSavedSince(
  organizationId: string,
  parentId: string,
  log: Record<string, unknown> | null,
  known: Iterable<string>
): Promise<Variation[]> {
  const ids = new Set([...known].map((id) => id.toLowerCase()))
  const listed = await storedJobVariations(organizationId, parentId)
  // An entry stored without an id gets a new one at every read, so it can never be told from a new variation: left out.
  const logged = variationsFromMaps(fallbackItemMaps(log ?? undefined).filter((row) => typeof row.id === 'string' && row.id.trim() !== ''))
  const rows: Variation[] = []
  for (const row of [...listed, ...logged]) {
    const key = row.id.trim().toLowerCase()
    if (ids.has(key)) continue
    ids.add(key)
    rows.push(row)
  }
  return rows
}

/**
 * Whether a stored variation is what this same call wrote (`set`, stamped with the call's own instant): the web SDK
 * runs a transaction again when the answer to its commit is lost, and the second run then reads its own save. The
 * number and place are compared too, because clearing a stale lock first carries the same stamp.
 */
function isOwnSave(stored: Record<string, unknown> | undefined, set: Record<string, unknown>, at: Timestamp, actorUid: string): boolean {
  const updatedAt = stored?.updatedAt as { toMillis?: () => number } | undefined
  return (
    stored?.updatedByUid === actorUid &&
    typeof updatedAt?.toMillis === 'function' &&
    updatedAt.toMillis() === at.toMillis() &&
    ['voNumber', 'sequence'].every((field) => !(field in set) || stored[field] === set[field])
  )
}

/**
 * Creates `variations/{id}` from its newest settings copy (the item copy or the log entry) for each of `ids` that has
 * none: an iPhone build saved it only there, and every change to it was refused (rulebook 1.198.0, §22). One transaction
 * that touches the job's log, so two people doing it at once never write over each other's change. The rules refuse a
 * READ of a missing variation, so which ones are there comes from the job's list. A removed one is left as it is.
 */
async function createFromSettingsCopies(organizationId: string, parentId: string, ids: ReadonlyArray<string>): Promise<number> {
  return runTransaction(db!, async (transaction) => {
    const log = logRead(await transaction.get(settingsLogRef(organizationId, parentId)))
    const listed = new Set((await storedJobVariations(organizationId, parentId)).map((row) => row.id.toLowerCase()))
    const missing = ids.filter((id) => id && !listed.has(id.toLowerCase()))
    if (missing.length === 0) return 0
    const items = await Promise.all(missing.map((id) => transaction.get(itemCopyRef(organizationId, id))))
    let created = 0
    missing.forEach((id, index) => {
      const maps = {
        log: fallbackItemMaps(log ?? undefined).filter((entry) => String(entry.id).toLowerCase() === id.toLowerCase()),
        item: items[index].exists() ? [items[index].data() as Record<string, unknown>] : [],
      }
      const stored = new Map([...maps.log, ...maps.item].map((map) => [variationFromFirestore(id, map), map]))
      const rows = [...stored.keys()]
      const [row] = mergeVariationSources([], rows.slice(0, maps.log.length), rows.slice(maps.log.length))
      if (!row || row.isDeleted) return
      const { recordType: _recordType, organizationId: _organizationId, ...fields } = stored.get(row)!
      transaction.set(variationRef(organizationId, id), { ...fields, id, parentId: row.parentId, parentType: row.parentType, isDeleted: false })
      created += 1
    })
    if (created > 0) writeLogIn(transaction, organizationId, { parentId, parentType: 'project' }, log, [], true)
    return created
  })
}

/**
 * Runs a change of one variation; when it is refused because the variation has only its settings copies, its document is
 * made from them and the change runs again (also when somebody else made it meanwhile; a refusal for another reason is
 * then simply given again). Nothing of a refused change is written, so running it again is safe.
 */
async function withVariationDocument<T>(organizationId: string, variation: Pick<Variation, 'id' | 'parentId'>, change: () => Promise<T>): Promise<T> {
  try {
    return await change()
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== 'permission-denied') throw error
    const looked = await createFromSettingsCopies(organizationId, variation.parentId, [variation.id]).then(() => true, () => false)
    if (!looked) throw error
    return change()
  }
}

/** A log entry whose dates are Firestore Timestamps already. */
const storedEntry = (fields: Record<string, unknown>): VariationSaveFields => ({ fields, timestampFields: [] })

/** Thrown when the variation itself saved but one of its copies did not (rulebook 1.52.0: never silent). */
export type VariationSaveOutcome = {
  /** The copies that did not save: 'item' (`settings/variationItem_{id}`) and / or 'log' (`settings/variations_{jobId}`). */
  copiesFailed: Array<'item' | 'log'>
}

/**
 * A variation somebody else removed meanwhile counts as gone (rulebook §1 `editOfMissingDocumentIsRefused`): a change to
 * it is refused, never written into the removed record and called saved. Asked inside the transaction that writes.
 */
function refuseIfRemoved(stored: Record<string, unknown> | null | undefined, variationId: string): void {
  if (documentBool(stored?.isDeleted) === true && editOfMissingDocumentIsRefused({ isCreate: false, exists: false })) {
    throw new MissingDocumentError(`variations/${variationId}`)
  }
}

/**
 * Saves a change to a variation that exists (a new one is `createVariation`). ONE transaction reads the variation and
 * writes it with its two copies (`settings/variationItem_{id}`, its entry in the job's log): all three or none, the same
 * fields on each, so they stay equal (rulebook 1.198.0, §22; a log with no room left is the one exception,
 * `savingWithLog`). An edit writes only what changed since the editor opened (`variationEditWriteFields`; review of
 * #330, HIGH 2), a changed line list laid over the one stored now: a line somebody else added meanwhile stays.
 */
async function persistVariationDocument(
  organizationId: string,
  variation: Variation,
  base?: Variation | null,
  /** The changed fields when the rulebook worked them out for this action (`variationStatusChangeFields`). */
  change?: DocumentWriteFields | null,
  stillWanted?: StillWanted
): Promise<VariationSaveOutcome> {
  const itemRef = itemCopyRef(organizationId, variation.id)
  const collectionRef = variationRef(organizationId, variation.id)
  const logRef = settingsLogRef(organizationId, variation.parentId)
  const metadata = writeMetadataFields(variation.updatedByUid || undefined, 'web') ?? {}
  const { logSaved } = await withVariationDocument(organizationId, variation, () =>
    savingWithLog((full) =>
      runTransaction(db!, async (transaction) => {
        const saved = await transaction.get(collectionRef)
        const item = await transaction.get(itemRef)
        const log = logRead(await transaction.get(logRef))
        const stored = saved.exists() ? (saved.data() as Record<string, unknown>) : null
        if (!variation.isDeleted) refuseIfRemoved(stored, variation.id)
        // With no stored copy the whole variation is written.
        const write = !stored
          ? { set: variationToFirestore(variation), remove: [] }
          : (change ?? variationEditWriteFields(base ?? variationFromFirestore(variation.id, stored), variation, stored))
        if (Object.keys(write.set).length === 0 && write.remove.length === 0) return
        stillWanted?.()
        const stamp = { updatedAt: serverTimestamp(), ...metadata }
        const fields = { ...firestoreUpdateFields(write), ...stamp }
        if (stored) transaction.update(collectionRef, fields)
        else transaction.set(collectionRef, { ...write.set, ...stamp })
        if (item.exists()) transaction.update(itemRef, fields)
        else transaction.set(itemRef, { ...documentAfterWrite(stored, write), ...stamp, ...variationItemCopyFields(variation, organizationId) })
        writeLogIn(transaction, organizationId, variation, log, [storedEntry({ id: variation.id, ...write.set })], full)
      })
    )
  )
  return { copiesFailed: logSaved ? [] : ['log'] }
}

/** The toast line for copies that did not save, or null. */
export function variationCopyWarning(outcome: VariationSaveOutcome | null | undefined): string | null {
  if (!outcome || outcome.copiesFailed.length === 0) return null
  return 'Saved, but the copy older iPhone builds read did not update. Open the variation and save it again.'
}

/** A job with no tracker document, read through the rulebook (1.63.0: on by default). */
export function emptyTracker(parentId: string, parentType: VariationParentType): VariationTracker {
  return {
    parentId,
    parentType,
    enabled: parseVariationTrackerDocument(parentId, null).enabled,
    numberingMode: 'lockSubmitted',
    prefix: 'VO-',
    padding: 3,
    version: 0,
  }
}

/** `variationTrackers/{parentId}` through the rulebook reader `parseVariationTrackerDocument` (1.52.0: the order lock). */
export function trackerFromFirestore(parentId: string, data: Record<string, unknown> | undefined): VariationTracker {
  const row = parseVariationTrackerDocument(parentId, data ?? null)
  const when = (ms: number | null) => (ms != null ? new Date(ms) : null)
  return {
    parentId,
    parentType: row.parentType,
    enabled: row.enabled,
    enabledAt: when(row.enabledAtMs),
    enabledByUid: row.enabledByUid,
    numberingMode: row.numberingMode,
    prefix: row.prefix,
    padding: row.padding,
    version: row.version,
    lockedByUid: row.lockedByUid,
    lockedByName: row.lockedByName,
    lockedAt: when(row.lockedAtMs),
    orderLocked: row.orderLocked,
    orderLockedByUid: row.orderLockedByUid,
    orderLockedByName: row.orderLockedByName,
    orderLockedAt: when(row.orderLockedAtMs),
  }
}

const lastVariationRows = new Map<string, Variation[]>()

export function subscribeParentVariations(
  organizationId: string,
  parentId: string,
  /** `answered`: each of the three places a variation can be kept has answered, so no rows means "none". */
  onRows: (rows: Variation[], answered: boolean) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onRows([], true)
    return () => {}
  }
  const key = `${organizationId}:${parentId}`
  const sources = {
    collection: [] as Variation[],
    fallback: [] as Variation[],
    items: [] as Variation[],
  }
  const answered = new Set<keyof typeof sources>()
  const publish = (from: keyof typeof sources) => {
    answered.add(from)
    const next = mergeVariationSources(sources.collection, sources.fallback, sources.items)
    const kept = retainLoadedRows(lastVariationRows.get(key) ?? [], next)
    lastVariationRows.set(key, kept)
    onRows(kept, answered.size === 3)
  }
  const unsubs = [
    listenToList(
      jobVariationsQuery(organizationId, parentId),
      (snap) => {
        // A denied collection write stays in the local cache until the server answers.
        if (snap.metadata.hasPendingWrites) return publish('collection')
        sources.collection = snap.docs.map((entry) =>
          variationFromFirestore(entry.id, entry.data() as Record<string, unknown>)
        )
        publish('collection')
      },
      // Refused by the security rules: every save also writes the job's log, read below. Any other failure is said.
      (error) => {
        if (!isPermissionDenied(error)) return onError?.(error)
        sources.collection = []
        publish('collection')
      }
    ),
    listenToDocument(
      settingsLogRef(organizationId, parentId),
      (snap) => {
        sources.fallback = snap.exists()
          ? variationsFromMaps(fallbackItemMaps(snap.data() as Record<string, unknown>))
          : []
        publish('fallback')
      },
      (error) => onError?.(error)
    ),
    listenToList(
      query(collection(db!, 'organizations', organizationId, 'settings'), where('recordType', '==', 'variationItem')),
      (snap) => {
        sources.items = itemCopiesOfJob(snap.docs, parentId)
        publish('items')
      },
      (error) => (isPermissionDenied(error) ? publish('items') : onError?.(error))
    ),
  ]
  return () => {
    for (const unsub of unsubs) unsub()
  }
}

const lastOrgVariationRows = new Map<string, Variation[]>()

/**
 * Company-wide list. iOS stores variations in the collection and in settings
 * logs (`variations_{parentId}` / `variationItem_{id}`). The collection alone
 * shows an empty rollup when the log is the copy that actually saved.
 */
export function subscribeOrganisationVariations(
  organizationId: string,
  /** `answered`: each of the three places a variation can be kept has answered, so no rows means "none". */
  onRows: (rows: Variation[], answered: boolean) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onRows(lastOrgVariationRows.get(organizationId) ?? [], true)
    return () => {}
  }
  const sources = {
    collection: [] as Variation[],
    fallback: [] as Variation[],
    items: [] as Variation[],
  }
  const answered = new Set<keyof typeof sources>()
  const publish = (from: keyof typeof sources) => {
    answered.add(from)
    const next = mergeVariationSources(sources.collection, sources.fallback, sources.items)
    const kept = retainLoadedRows(lastOrgVariationRows.get(organizationId) ?? [], next)
    lastOrgVariationRows.set(organizationId, kept)
    onRows(kept, answered.size === 3)
  }
  const settings = collection(db, 'organizations', organizationId, 'settings')
  const unsubs = [
    listenToList(
      variationsCollection(organizationId),
      (snap) => {
        if (snap.metadata.hasPendingWrites) return publish('collection')
        sources.collection = snap.docs.map((entry) =>
          variationFromFirestore(entry.id, entry.data() as Record<string, unknown>)
        )
        publish('collection')
      },
      // The security rules give this list per job only; every save also writes the settings copies read below.
      (error) => (isPermissionDenied(error) ? publish('collection') : onError?.(error))
    ),
    listenToList(
      query(settings, where('recordType', '==', 'variationLog')),
      (snap) => {
        sources.fallback = snap.docs.flatMap((entry) =>
          variationsFromMaps(fallbackItemMaps(entry.data() as Record<string, unknown>))
        )
        publish('fallback')
      },
      (error) => onError?.(error)
    ),
    listenToList(
      query(settings, where('recordType', '==', 'variationItem')),
      (snap) => {
        sources.items = snap.docs.flatMap((entry) => {
          const data = entry.data() as Record<string, unknown>
          const rawId = (typeof data.id === 'string' && data.id) || entry.id.replace(/^variationItem_/, '')
          return [variationFromFirestore(rawId, data)]
        })
        publish('items')
      },
      (error) => onError?.(error)
    ),
  ]
  return () => {
    for (const unsub of unsubs) unsub()
  }
}

export async function loadVariationTracker(organizationId: string, parentId: string): Promise<VariationTracker> {
  const snap = await getDoc(trackerRef(organizationId, parentId))
  return trackerFromFirestore(parentId, snap.exists() ? (snap.data() as Record<string, unknown>) : undefined)
}

export function subscribeVariationTracker(
  organizationId: string,
  parentId: string,
  onTracker: (tracker: VariationTracker) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  if (!db) {
    onTracker(emptyTracker(parentId, 'project'))
    return () => {}
  }
  return listenToDocument(
    trackerRef(organizationId, parentId),
    (snap) => {
      onTracker(trackerFromFirestore(parentId, snap.exists() ? (snap.data() as Record<string, unknown>) : undefined))
    },
    (error) => onError?.(error)
  )
}

async function listParentVariations(organizationId: string, parentId: string): Promise<Variation[]> {
  const [collectionRows, fallbackRows, itemDocs] = await Promise.all([
    readCollectionVariations(organizationId, parentId),
    readFallbackVariations(organizationId, parentId),
    readItemDocVariations(organizationId, parentId),
  ])
  return mergeVariationSources(collectionRows, fallbackRows, itemDocs)
}

/** The three counters worked out from the lines (rulebook 1.146.0 `variationRowWithCounters`). */
function withCounters(row: Variation): Variation {
  const { totalLabourHours, materialLineCount, evidenceCount } = variationRowWithCounters(variationSaveRowOf(row))
  return { ...row, totalLabourHours, materialLineCount, evidenceCount }
}

/**
 * Variation notice recipients (rulebook §13): `receivesJobNotification` (admins always; a manager only as an
 * assigned manager of this job — seeing the job in the list is not enough), then `excludeActor` (never the person
 * who made the change under any of their ids, no inactive account). No "all admins" fallback beyond that rule.
 */
export function variationRecipientIds(
  users: ReadonlyArray<User>,
  actorId: string | null | undefined,
  assignedManagerUserIds: ReadonlyArray<string>
): string[] {
  return variationNoticeRecipients({ roster: rulebookRoster(users), jobManagerUserIds: assignedManagerUserIds, actorUserId: actorId })
}

/** Saves a rulebook notice's rows; the actor is the signed-in user, who `saveInboxNotification` names. */
async function saveVariationNotices(organizationId: string, notices: VariationNotice[]): Promise<void> {
  await Promise.all(
    notices.map((notice) =>
      saveInboxNotification({
        organizationId,
        type: notice.type,
        title: notice.title,
        message: notice.message,
        userId: notice.userId,
        relatedId: notice.relatedId,
        ...('catalogue' in notice ? { catalogue: notice.catalogue as 'projects' | 'smallWorks' } : {}),
      })
    )
  )
}

/** The new variations whose managers were told, in this tab. */
const announced = new Set<string>()

/**
 * Adds a variation. Rulebook 1.168.0 (§22 "Saving a variation"): ONE transaction reads the job's log
 * (`settings/variations_{jobId}`) and its `variations`, makes the variation from the screen's rows plus those
 * (`newVariationRow`: the number and the place are checked there), and writes `variations/{id}`, its
 * `settings/variationItem_{id}` copy and the log entry together: all three or none (a log with no room left is the one
 * exception, `savingWithLog`). Someone else's save of this job touches the same log, so the transaction runs again on
 * what they saved: two people adding at once never get the same number.
 *
 * `id` is made once when the form opens and passed on every press of Save. A variation of that id already saved (the
 * answer to its commit was lost, or an earlier press was) is kept, never refused for its own number and never added
 * twice; what was typed since goes in as an edit. Online only (`OFFLINE_ACTIONS` has no `variations.save`).
 */
export async function createVariation(input: {
  /** The new variation's id, one per opened form (`newUuid`). Without it each call is a new variation. */
  id?: string
  organizationId: string
  parentType: VariationParentType
  parentId: string
  parentName: string
  origin: VariationOrigin
  voNumber?: string
  heading: string
  description: string
  status?: VariationStatus
  labour: VariationLabourLine[]
  materials: VariationMaterialLine[]
  customLines?: VariationCustomLine[]
  subcontractorLines?: VariationSubcontractorLine[]
  evidence: VariationEvidence[]
  actor: { uid: string; name: string }
  users?: User[]
  managerIds?: string[]
  existingRows?: Variation[]
  tracker?: VariationTracker
  stillWanted?: StillWanted
}): Promise<Variation & { saveOutcome: VariationSaveOutcome }> {
  if (!db) throw new Error('Firestore not configured')
  const id = input.id ?? newUuid()
  const allRows = input.existingRows ?? (await listParentVariations(input.organizationId, input.parentId))
  const tracker = input.tracker ?? (await loadVariationTracker(input.organizationId, input.parentId))
  const nowMs = Date.now()
  const others = (rows: ReadonlyArray<{ id: string; voNumber: string; sequence?: number | null; numberHistory?: ReadonlyArray<{ from?: unknown; to?: unknown }> | null }>) =>
    rows.filter((row) => (row.id || '').toLowerCase() !== id.toLowerCase())
  const itemRef = itemCopyRef(input.organizationId, id)
  const logRef = settingsLogRef(input.organizationId, input.parentId)
  let written: Variation | null = null
  const { result: stored, logSaved } = await savingWithLog((full) => runTransaction(db!, async (transaction) => {
    // The settings copy first: the rules refuse a read of a `variations` document that is not there, and allow one of
    // a missing settings document. The copy is written with the variation, so it is there only after a save.
    if ((await transaction.get(itemRef)).exists()) {
      const saved = await transaction.get(variationRef(input.organizationId, id))
      if (saved.exists()) {
        // Saved by an earlier press and removed since: this press is an edit of a removed variation.
        refuseIfRemoved(saved.data() as Record<string, unknown>, id)
        const row = variationFromFirestore(id, saved.data() as Record<string, unknown>)
        // This press's own save (its instant), or an earlier press's: that one is not what was typed now.
        if (row.createdAt.getTime() !== nowMs) written = null
        return row
      }
    }
    const log = logRead(await transaction.get(logRef))
    const listed = await storedJobVariations(input.organizationId, input.parentId)
    // Rulebook 1.146.0 `newVariationRow` (owner 26 Nov): the number the person saw in the field is saved exactly as
    // typed; only a caller with no field (the tracker's quick add) gets the next number. A number ever held is refused.
    const created = newVariationRow({
      id,
      organizationId: input.organizationId,
      parentType: input.parentType,
      parentId: input.parentId,
      parentName: input.parentName,
      origin: input.origin,
      voNumber: input.voNumber,
      heading: input.heading,
      description: input.description,
      status: input.status,
      labour: input.labour,
      materials: input.materials,
      customLines: input.customLines,
      subcontractorLines: input.subcontractorLines,
      evidence: input.evidence.map(({ uploadedAt, ...item }) => ({ ...item, uploadedAtMs: uploadedAt.getTime() })),
      existing: [...others(allRows), ...others(listed), ...others(parseVariationLogDocument(input.parentId, log))],
      tracker,
      actor: input.actor,
      nowMs,
    })
    if (!created.row) throw new Error(created.error)
    // A new variation has neither date yet and no removed evidence: the screen's copy leaves them off.
    const { submittedAt: _submittedAt, closedAt: _closedAt, removedEvidence: _removedEvidence, ...row } = variationFromSaveRow(created.row)
    const map = variationToFirestore(row)
    input.stillWanted?.()
    transaction.set(variationRef(input.organizationId, id), map, { merge: true })
    transaction.set(itemRef, { ...map, ...variationItemCopyFields(row, input.organizationId) }, { merge: true })
    writeLogIn(transaction, input.organizationId, input, log, [storedEntry(map)], full)
    written = row
    return null
  }))
  let draft = (written ?? stored) as Variation
  let outcome: VariationSaveOutcome = { copiesFailed: logSaved ? [] : ['log'] }
  if (!written && stored) {
    // Saved by an earlier press: what was typed since goes in as an edit (its number stays the one it was saved with).
    draft = {
      ...stored,
      heading: input.heading,
      description: input.description,
      labour: input.labour,
      materials: input.materials,
      customLines: input.customLines ?? stored.customLines,
      subcontractorLines: input.subcontractorLines ?? stored.subcontractorLines,
    }
    outcome = await updateVariation({ organizationId: input.organizationId, variation: draft, actorUid: input.actor.uid, base: stored, stillWanted: input.stillWanted })
  }
  // Once for each variation, however often Save is pressed: the answer to an earlier press can come after this one's.
  if (input.users && !announced.has(id)) {
    announced.add(id)
    void saveVariationNotices(
      input.organizationId,
      variationAddedNotices({
        organizationId: input.organizationId,
        variation: draft,
        roster: rulebookRoster(input.users),
        jobManagerUserIds: input.managerIds || [],
        actorUserId: input.actor.uid,
      })
    ).catch(() => {})
  }
  return { ...draft, saveOutcome: outcome }
}

/**
 * Save an edit. `base` is the copy the editor opened (review of #330, HIGH 2): only the fields that differ from it
 * are written (`variationEditWriteFields`). Every caller passes it; without it the stored copy is the base.
 */
export async function updateVariation(input: {
  organizationId: string
  variation: Variation
  actorUid: string
  base: Variation | null
  stillWanted?: StillWanted
}): Promise<VariationSaveOutcome> {
  const next = withCounters({ ...input.variation, updatedByUid: input.actorUid, updatedAt: new Date() })
  return persistVariationDocument(input.organizationId, next, input.base ? withCounters(input.base) : null, null, input.stillWanted)
}

/**
 * Rulebook 1.52.0 (`variationEvidenceAddWriteFields`): links uploaded files to the variation in one transaction on
 * `variations/{id}` built from the stored document (a file someone else added meanwhile is kept; at most 10), then the
 * same on its `settings/variationItem_{id}` copy and the settings log. Tried twice. Review of #330, HIGH 1: a file
 * already on the stored list counts as linked (a first attempt can commit while the client sees an error), so the
 * caller deletes only `notLinked` — files refused for the 10-file limit, or (when both attempts throw) files a fresh
 * read shows are not on the variation.
 */
export async function addVariationEvidence(input: {
  organizationId: string
  variation: Variation
  entries: VariationEvidence[]
  actorUid: string
}): Promise<{ linked: string[]; notLinked: string[]; copiesFailed: Array<'item' | 'log'>; error: unknown | null }> {
  if (!db) throw new Error('Firestore not configured')
  const collectionRef = variationRef(input.organizationId, input.variation.id)
  const itemRef = itemCopyRef(input.organizationId, input.variation.id)
  const now = Timestamp.now()
  const entries = input.entries.map((item) => sanitizeForFirestore({ ...item, uploadedAt: Timestamp.fromDate(item.uploadedAt) }) as Record<string, unknown>)
  const keys = entries.map((entry) => String(entry.storagePath || entry.id))
  const stamp = { updatedByUid: input.actorUid, updatedAt: now, ...(writeMetadataFields(input.actorUid, 'web') ?? {}) }
  const attempt = () =>
    withVariationDocument(input.organizationId, input.variation, () => runTransaction(db!, async (transaction) => {
      const snap = await transaction.get(collectionRef)
      if (!snap.exists()) throw new Error('This variation was removed on another device.')
      refuseIfRemoved(snap.data() as Record<string, unknown>, input.variation.id)
      const write = variationEvidenceAddWriteFields(snap.data() as Record<string, unknown>, entries)
      if (write.set) transaction.update(collectionRef, { ...write.set, ...stamp })
      return { write, stored: snap.data() as Record<string, unknown> }
    }))
  let result: Awaited<ReturnType<typeof attempt>> | null = null
  let failure: unknown = null
  try {
    result = await attempt()
  } catch (first) {
    console.warn('[variations] linking evidence failed, trying once more', first)
    try {
      result = await attempt()
    } catch (second) {
      failure = second
    }
  }
  if (!result) {
    // Both attempts threw. A fresh read decides which files are on the variation; only the others may be deleted.
    console.error('[variations] evidence could not be linked', failure)
    try {
      // From the server, never the offline cache: a cached copy could miss a link that committed.
      const fresh = await getDocFromServer(collectionRef)
      const onVariation = new Set(fresh.exists() ? variationEvidenceKeys(fresh.data() as Record<string, unknown>) : [])
      return { linked: keys.filter((key) => onVariation.has(key)), notLinked: keys.filter((key) => !onVariation.has(key)), copiesFailed: [], error: failure }
    } catch (readError) {
      // Nothing can be proven unlinked: keep every file (an admin can remove an orphan; §24 recovery).
      console.error('[variations] the variation could not be read after the failed link; the files are kept', readError)
      return { linked: [], notLinked: [], copiesFailed: [], error: failure }
    }
  }
  const linked = [...result.write.added, ...result.write.alreadyLinked]
  const copiesFailed: Array<'item' | 'log'> = []
  if (result.write.set) {
    try {
      await runTransaction(db!, async (transaction) => {
        const snap = await transaction.get(itemRef)
        if (!snap.exists()) return
        const write = variationEvidenceAddWriteFields(snap.data() as Record<string, unknown>, entries)
        if (write.set) transaction.update(itemRef, { ...write.set, ...stamp })
      })
    } catch (error) {
      copiesFailed.push('item')
      console.error('[variations] evidence did not reach the settings copy', error)
    }
    try {
      const next = variationFromFirestore(input.variation.id, { ...result.stored, ...result.write.set })
      await saveVariationSettingsLog(input.organizationId, next, storedEntry({ id: next.id, evidence: result.write.set.evidence, evidenceCount: result.write.set.evidenceCount }))
    } catch (error) {
      copiesFailed.push('log')
      console.error('[variations] evidence did not reach the settings log', error)
    }
  }
  return { linked, notLinked: result.write.refused, copiesFailed, error: null }
}

/**
 * Rulebook 1.27.0 §24 (`variationEvidenceRemovalWriteFields`, owner decision 4): unlinks one evidence file and records
 * `{ path, name, removedBy, removedAt }` on the variation's `removedEvidence`, as one partial update of
 * `variations/{id}` (and of its `settings/variationItem_{id}` copy and settings-log entry, best effort, which iOS reads
 * as a fallback). The list is built from the stored document, never from the screen's copy. Returns the variation as
 * saved, or null when the file is no longer on it.
 */
export async function removeVariationEvidence(input: {
  organizationId: string
  variation: Variation
  evidenceId: string
  actorUid: string
}): Promise<Variation | null> {
  if (!db) throw new Error('Firestore not configured')
  const collectionRef = variationRef(input.organizationId, input.variation.id)
  const itemRef = itemCopyRef(input.organizationId, input.variation.id)
  const removedAt = Timestamp.now()
  const metadata = writeMetadataFields(input.actorUid, 'web') ?? {}
  const stamp = { updatedByUid: input.actorUid, updatedAt: removedAt, ...metadata }
  // The read and the write are one transaction, so a file added or removed by someone else meanwhile is never lost.
  const primary = await withVariationDocument(input.organizationId, input.variation, () => runTransaction(db!, async (transaction) => {
    const snap = await transaction.get(collectionRef)
    const stored = snap.exists() ? (snap.data() as Record<string, unknown>) : variationToFirestore(input.variation)
    refuseIfRemoved(stored, input.variation.id)
    const write = variationEvidenceRemovalWriteFields(stored, {
      evidenceId: input.evidenceId,
      removedBy: input.actorUid,
      removedAt,
      variationId: input.variation.id,
    })
    if (write && snap.exists()) transaction.update(collectionRef, { ...write.set, ...stamp })
    return { stored, write, exists: snap.exists() }
  }))
  const { stored, write } = primary
  if (!write) return null
  const results = await Promise.allSettled([
    primary.exists ? Promise.resolve() : Promise.reject(new Error('missing')),
    (async () => {
      const item = await getDoc(itemRef)
      if (!item.exists()) return
      const itemWrite = variationEvidenceRemovalWriteFields(item.data() as Record<string, unknown>, {
        evidenceId: input.evidenceId,
        removedBy: input.actorUid,
        removedAt,
        variationId: input.variation.id,
      })
      if (itemWrite) await updateDoc(itemRef, { ...itemWrite.set, ...stamp })
    })(),
  ])
  if (results[0].status === 'rejected' && results[1].status === 'rejected') {
    const first = results[0].reason
    throw first instanceof Error ? first : new Error('Could not update this variation.')
  }
  const next = variationFromFirestore(input.variation.id, { ...stored, ...write.set, updatedByUid: input.actorUid, updatedAt: removedAt })
  // The settings log (iOS fallback) gets the shorter evidence list through its own partial write.
  await saveVariationSettingsLog(input.organizationId, next, storedEntry(variationToFirestore(next))).catch(() => undefined)
  return next
}

export async function setVariationStatus(input: {
  organizationId: string
  variation: Variation
  status: VariationStatus
  actor: { uid: string; name: string }
  stillWanted?: StillWanted
}): Promise<Variation> {
  // Rulebook 1.146.0 `variationStatusChangeFields`: Submitted / Closed lock the number, Open clears the lock in the
  // same write; `variationRowWithStatus` is the variation as the screen then holds it.
  const change = { status: input.status, actor: input.actor, nowMs: Date.now() }
  const row = variationRowWithCounters(variationSaveRowOf(input.variation))
  const next = { ...variationFromSaveRow(variationRowWithStatus(row, change)), removedEvidence: input.variation.removedEvidence }
  const write = variationStatusChangeFields(row, change)
  await persistVariationDocument(input.organizationId, next, withCounters(input.variation), {
    set: firestoreSaveFields({ fields: write.set, timestampFields: write.timestampFields }),
    remove: write.remove,
  }, input.stillWanted)
  return next
}

export async function softDeleteVariation(organizationId: string, variation: Variation, actorUid: string): Promise<VariationSaveOutcome> {
  return updateVariation({
    organizationId,
    variation: { ...variation, isDeleted: true },
    actorUid,
    base: variation,
  })
}

export async function loadCustomTrades(organizationId: string): Promise<string[]> {
  if (!db) return []
  const snap = await getDoc(doc(db, 'organizations', organizationId, 'settings', VARIATION_TRADES_DOCUMENT_ID))
  // Rulebook 1.9.0 `parseVariationTrades`.
  return parseVariationTrades(snap.exists() ? (snap.data() as Record<string, unknown>) : null).customTrades
}

export async function saveCustomTrade(organizationId: string, trade: string): Promise<string[]> {
  const name = trade.trim()
  if (!name || !db) return []
  const ref = doc(db, 'organizations', organizationId, 'settings', VARIATION_TRADES_DOCUMENT_ID)
  const snap = await getDoc(ref)
  const stored = snap.exists() ? (snap.data() as Record<string, unknown>) : null
  // Rulebook 1.9.0 `variationTradesWriteFields`: only the trade added in this action.
  const write = variationTradesWriteFields(stored, { add: [name] })
  if (!write) return parseVariationTrades(stored).customTrades
  // Added to the list as the server has it, so a trade somebody else adds in the same second stays.
  await setDoc(ref, { customTrades: arrayUnion(name) }, { merge: true })
  return write.set.customTrades
}

/**
 * The tracker's stored order lock (rulebook 1.52.0, `variationTrackerWriteFields` `lockOrder` / `unlockOrder`): while
 * `orderLocked` is set nobody moves or renumbers a variation of the job (`applyVariationOrder` and the security rules
 * refuse it). Admins and the job's managers set it. The older 5-minute editing lock (`lockedByUid` / `lockedAt`) is
 * retired on web: a save is a transaction that refuses when the variations changed (`variationRenumberConflict`), and
 * `renumbered` still clears any old lock fields.
 */
export async function setTrackerOrderLock(input: {
  organizationId: string
  parentId: string
  parentType: VariationParentType
  locked: boolean
  actor: { uid: string; name: string }
}): Promise<void> {
  const ref = trackerRef(input.organizationId, input.parentId)
  const snap = await getDoc(ref)
  const stored = snap.exists() ? (snap.data() as Record<string, unknown>) : null
  const write = variationTrackerWriteFields(
    stored,
    input.locked
      ? { kind: 'lockOrder', parentId: input.parentId, parentType: input.parentType, actorUid: input.actor.uid, actorName: input.actor.name, at: Timestamp.now() }
      : { kind: 'unlockOrder' }
  )
  if (!write) return
  if (stored) await updateDoc(ref, firestoreUpdateFields(write))
  else await setDoc(ref, write.set, { merge: true })
}

/**
 * One-time. Writes sequence only. Does not change any VO number. Review of #330: turning the tracker off keeps a stored
 * order lock (`orderLocked`); while it is set the sequence writes would be refused, so turning the tracker on is
 * refused first with "Order is locked by X" — the Lock order switch unlocks it (it stays usable while the tracker is
 * off and locked).
 */
export async function enableTracker(input: {
  organizationId: string
  parentId: string
  parentType: VariationParentType
  actorUid: string
}): Promise<void> {
  const current = await getDoc(trackerRef(input.organizationId, input.parentId))
  const lock = trackerFromFirestore(input.parentId, current.exists() ? (current.data() as Record<string, unknown>) : undefined)
  if (lock.orderLocked) {
    throw new Error(`Order is locked by ${lock.orderLockedByName || 'someone'}. Unlock it (Lock order) before turning the tracker on.`)
  }
  const rows = (await listParentVariations(input.organizationId, input.parentId)).filter((row) => !row.isDeleted)
  const ordered = orderForTrackerEnable(rows)
  const now = new Date()
  for (const [index, row] of ordered.entries()) {
    try {
      await persistVariationDocument(
        input.organizationId,
        {
          ...row,
          sequence: index + 1,
          // 1.63.0: the lock follows the status (`variationStatusWriteFields`), so a stale lock on an Open row is cleared.
          voNumberLocked: variationStatusWriteFields(row.status).voNumberLocked,
          updatedAt: now,
          updatedByUid: input.actorUid,
        },
        row
      )
    } catch (error) {
      // One removed meanwhile needs no place; it never stops the tracker being turned on.
      if (!(error instanceof MissingDocumentError)) throw error
    }
  }
  // Rulebook 1.9.0 `variationTrackerWriteFields` (enable): an existing tracker keeps its mode, prefix, padding and
  // version; a new one is created with the defaults.
  const ref = trackerRef(input.organizationId, input.parentId)
  const trackerSnap = await getDoc(ref)
  const stored = trackerSnap.exists() ? (trackerSnap.data() as Record<string, unknown>) : null
  const write = variationTrackerWriteFields(stored, {
    kind: 'enable',
    parentId: input.parentId,
    parentType: input.parentType,
    actorUid: input.actorUid,
    at: Timestamp.fromDate(now),
  })
  if (!write) return
  if (stored) await updateDoc(ref, firestoreUpdateFields(write))
  else await setDoc(ref, write.set, { merge: true })
}

export async function setTrackerMode(
  organizationId: string,
  parentId: string,
  numberingMode: 'lockSubmitted' | 'resequenceAll'
): Promise<void> {
  const ref = trackerRef(organizationId, parentId)
  const snap = await getDoc(ref)
  const write = variationTrackerWriteFields(snap.exists() ? (snap.data() as Record<string, unknown>) : null, {
    kind: 'mode',
    numberingMode,
  })
  if (!write) return
  if (snap.exists()) await updateDoc(ref, firestoreUpdateFields(write))
  else await setDoc(ref, { ...write.set, parentId }, { merge: true })
}

export async function disableTracker(organizationId: string, parentId: string, parentType?: VariationParentType): Promise<void> {
  const ref = trackerRef(organizationId, parentId)
  const snap = await getDoc(ref)
  // Rulebook 1.63.0: with no tracker document the tracker reads as on, so turning it off writes `enabled: false`.
  if (!snap.exists()) {
    const created = variationTrackerWriteFields(null, { kind: 'disable', parentId, parentType })
    if (created) await setDoc(ref, created.set)
    return
  }
  const write = variationTrackerWriteFields(snap.data() as Record<string, unknown>, { kind: 'disable' })
  if (write) await updateDoc(ref, firestoreUpdateFields(write))
}

export class VariationsChangedError extends Error {
  constructor() {
    super(VARIATION_RENUMBER_STALE_MESSAGE)
    this.name = 'VariationsChangedError'
  }
}

// Rulebook 1.107.0: the fields `variationRenumberPlan` / `variationRenumberConflict` read (`statusHistory`,
// `submittedAt`, `closedAt` say whether a variation was ever sent to the client; not part of the conflict fingerprint).
const renumberRow = variationNumberChangeRow

/**
 * Rulebook 1.63.0 (`variationStaleNumberLocks`): clears a stale `voNumberLocked: true` on an Open variation (reopened
 * before 1.63.0) in its own small transaction, before a number change — the rules read the STORED lock. It re-reads the
 * variation and clears the lock only while it is still Open with the lock set (review of #388).
 */
async function clearStaleNumberLock(organizationId: string, id: string, stamp: Record<string, unknown>): Promise<void> {
  const docRef = variationRef(organizationId, id)
  await runTransaction(db!, async (transaction) => {
    const snap = await transaction.get(docRef)
    if (!snap.exists()) return
    const fresh = renumberRow(variationFromFirestore(id, snap.data() as Record<string, unknown>))
    if (variationStaleNumberLocks([fresh]).length === 0) return
    transaction.update(docRef, { voNumberLocked: false, ...stamp })
  })
}

/**
 * Rulebook 1.52.0 (`variationRenumberPlan`, `variationRenumberConflict`, `variationRenumberWriteFields`): saves a new
 * tracker order. In one transaction it reads the tracker and every variation of the job as STORED, refuses with
 * `VariationsChangedError` when they changed since the screen loaded them (`baseRows`), works out the numbers from the
 * stored copies (pinned Submitted / Closed keep theirs; a number ever issued is never reused) and writes only each
 * row's `sequence` and, when its number changes, `voNumber` with one appended `numberHistory` entry; the tracker
 * version goes up, and (1.168.0) the job's log is read and written in it, so a variation added at the same moment is
 * seen. Then the `settings/variationItem_{id}` copies get the same numbers; a copy that fails is returned, never
 * swallowed. Returns the plan rows that changed.
 */
export async function applyVariationOrder(input: {
  organizationId: string
  parentId: string
  order: string[]
  baseRows: Variation[]
  tracker: VariationTracker
  actor: { uid: string; name: string }
  notifyUserIds?: string[]
}): Promise<{ changed: Array<{ id: string; from: string; to: string }>; copiesFailed: string[] }> {
  if (!db) throw new Error('Firestore not configured')
  // A variation added since the screen loaded is not in `baseRows`: the job's ids are compared first.
  let current = await readCollectionVariations(input.organizationId, input.parentId)
  const baseIds = new Set(input.baseRows.filter((row) => row.id).map((row) => row.id.toLowerCase()))
  if (current.some((row) => !baseIds.has(row.id.toLowerCase()))) throw new VariationsChangedError()
  // A row with only its settings copies gets its document first, so it can move with the others.
  const listedIds = new Set(current.map((row) => row.id.toLowerCase()))
  const copiesOnly = input.baseRows.filter((row) => row.id && !row.isDeleted && !listedIds.has(row.id.toLowerCase())).map((row) => row.id)
  if (copiesOnly.length > 0) {
    const created = await createFromSettingsCopies(input.organizationId, input.parentId, copiesOnly).catch((error) => {
      console.error('[variations] a variation without its document could not be created from its copies', error)
      return 0
    })
    if (created > 0) current = await readCollectionVariations(input.organizationId, input.parentId)
  }
  const trackerDoc = trackerRef(input.organizationId, input.parentId)
  const logRef = settingsLogRef(input.organizationId, input.parentId)
  const now = Timestamp.now()
  const stamp = { updatedAt: now, updatedByUid: input.actor.uid, ...(writeMetadataFields(input.actor.uid, 'web') ?? {}) }
  // Rulebook 1.63.0 (`variationStaleNumberLocks`): an Open variation that still stores `voNumberLocked: true` (reopened
  // before 1.63.0) is unlocked first, in its own write — the rules read the STORED lock, so a number change in the
  // same transaction would be refused ("Missing or insufficient permissions", bug of 17 Nov). Review of #388: each
  // clear is a small transaction that re-reads the variation and clears the lock only while it is still Open with the
  // lock set, so a variation submitted on another device meanwhile keeps its lock.
  for (const id of variationStaleNumberLocks(current.map(renumberRow))) await clearStaleNumberLock(input.organizationId, id, stamp)
  // Only ids with a `variations/{id}` document are read in the transaction: the read rule refuses a missing document
  // (its rule reads `resource.data`), which made the whole save fail with "Missing or insufficient permissions" on a
  // job with a variation stored only in its settings copies (older iPhone). A row that could not be created from them
  // above is handled by `variationRenumberMissingRefusal` with its own message, and only when the new order changes it.
  const collectionIds = new Set(current.map((row) => row.id.toLowerCase()))
  type OrderSave = { plan: ReturnType<typeof variationRenumberPlan>; writes: Array<{ id: string; set: Record<string, unknown> }>; stored: Map<string, Record<string, unknown>> }
  let written: OrderSave | null = null
  const { result: outcome, logSaved } = await savingWithLog((full) => runTransaction(db!, async (transaction): Promise<OrderSave> => {
    const trackerSnap = await transaction.get(trackerDoc)
    const log = logRead(await transaction.get(logRef))
    const snaps = await Promise.all(
      input.baseRows.map((row) =>
        collectionIds.has(row.id.toLowerCase()) ? transaction.get(variationRef(input.organizationId, row.id)) : Promise.resolve(null)
      )
    )
    const stored = new Map<string, Record<string, unknown>>()
    const live: Variation[] = input.baseRows.map((row, index) => {
      const snap = snaps[index]
      if (!snap || !snap.exists()) return row
      const data = snap.data() as Record<string, unknown>
      stored.set(row.id, data)
      return variationFromFirestore(row.id, data)
    })
    // Run again after its own save went through (`isOwnSave`): that save stands, it is no conflict with itself.
    if (written?.writes.some((write) => isOwnSave(stored.get(write.id), write.set, now, input.actor.uid))) return written
    // Rulebook 1.168.0: a variation added since the screen's list was read.
    if ((await rowsSavedSince(input.organizationId, input.parentId, log, baseIds)).length > 0) throw new VariationsChangedError()
    if (variationRenumberConflict(input.baseRows.map(renumberRow), live.map(renumberRow))) throw new VariationsChangedError()
    const trackerStored = trackerFromFirestore(input.parentId, trackerSnap.exists() ? (trackerSnap.data() as Record<string, unknown>) : undefined)
    const plan = variationRenumberPlan({
      rows: live.map(renumberRow),
      order: input.order,
      prefix: trackerStored.prefix,
      padding: trackerStored.padding,
      // Review of #330, MEDIUM 4: the stored order lock refuses every move (the rules refuse it too).
      orderLocked: trackerStored.orderLocked,
    })
    // A pinned row never moves; a locked order never changes.
    if (plan.refused) throw new Error(plan.refused)
    // Review of #330, MEDIUM 5: a changed row with only its settings copies (older iPhone) refuses the whole save,
    // so no duplicate number is left behind.
    const missing = variationRenumberMissingRefusal(plan.changes, [...stored.keys()])
    if (missing) throw new Error(missing)
    const writes: Array<{ id: string; set: Record<string, unknown> }> = []
    for (const change of plan.changes) {
      const data = stored.get(change.id)
      if (!data) continue
      const write = variationRenumberWriteFields({ stored: data, to: change.to, sequence: change.sequence, at: now, byUid: input.actor.uid })
      if (!write) continue
      transaction.update(variationRef(input.organizationId, change.id), { ...write.set, ...stamp })
      writes.push({ id: change.id, set: write.set })
    }
    const renumbered = trackerSnap.exists()
      ? variationTrackerWriteFields(trackerSnap.data() as Record<string, unknown>, { kind: 'renumbered' })
      : null
    if (renumbered) transaction.update(trackerDoc, firestoreUpdateFields(renumbered))
    // Every changed variation's log entry in one write, in the order they changed.
    const entries = writes.flatMap((write) => {
      const { log: entry } = variationRenumberCopyWrites({
        variationId: write.id,
        stored: stored.get(write.id),
        set: write.set,
        item: null,
        actorUserId: input.actor.uid,
        atMs: now.toMillis(),
      })
      return entry ? [entry] : []
    })
    writeLogIn(transaction, input.organizationId, { parentId: input.parentId, parentType: input.baseRows[0]?.parentType ?? 'project' }, log, entries, full)
    written = { plan, writes, stored }
    return written
  }))
  const copiesFailed = new Set<string>(logSaved ? [] : outcome.writes.map((write) => write.id))
  await Promise.all(
    outcome.writes.map(async (write) => {
      const itemRef = itemCopyRef(input.organizationId, write.id)
      try {
        const item = await getDoc(itemRef)
        const copy = item.exists()
          ? variationRenumberCopyWrites({
              variationId: write.id,
              stored: outcome.stored.get(write.id),
              set: write.set,
              item: item.data() as Record<string, unknown>,
              actorUserId: input.actor.uid,
              atMs: now.toMillis(),
            }).item
          : null
        if (copy) await updateDoc(itemRef, { ...firestoreSaveFields(copy), ...stamp })
      } catch (error) {
        copiesFailed.add(write.id)
        console.error('[variations] a renumbered settings copy did not save', error)
      }
    })
  )
  const changed = outcome.plan.rows.filter((row) => row.changed).map((row) => ({ id: row.id, from: row.from, to: row.to }))
  if (changed.length > 0) {
    const parentName = input.baseRows[0]?.parentName
    await saveVariationNotices(
      input.organizationId,
      variationRenumberedNotices({
        organizationId: input.organizationId,
        parentId: input.parentId,
        parentName,
        actorName: input.actor.name,
        actorUserId: input.actor.uid,
        recipientUserIds: input.notifyUserIds || [],
      })
    ).catch(() => {})
  }
  return { changed, copiesFailed: [...copiesFailed] }
}

/**
 * Rulebook 1.107.0 (§22, owner decision 7 Dec): "Change number" on the tracker — types a new number for one Open
 * variation. Reads every `variations/{id}` of the job (removed included) and asks `variationNumberChangeChoice` first
 * (a refusal or an unanswered reuse question throws before anything is written). When the stored copy still has
 * `voNumberLocked: true` (`variationNumberChangeWriteFields` `clearStaleLockFirst`) the lock is cleared on its own
 * first. Then ONE transaction re-reads the tracker and every variation of the job, re-runs the choice on the stored
 * copies (`variationNumberChangeWrites`; a reuse the user confirmed stays allowed), writes
 * `variationNumberChangeWriteFields(...).set` on the variation and ALWAYS writes the tracker
 * (`variationNumberChangeTrackerWriteFields`: the `renumbered` update, or the `enable` create on a job with none), so
 * two changes — or a change and a drag — on one job serialise; the job's log is read and written in it too (1.168.0), so
 * a variation added at the same moment counts. Then the `settings/variationItem_{id}` copy takes the same fields, as
 * `applyVariationOrder` does (a failed copy is returned, never swallowed), and the job's managers are told
 * (`variation_renumbered`, never the actor).
 */
export async function changeVariationNumber(input: {
  organizationId: string
  parentId: string
  parentType: VariationParentType
  variationId: string
  typed: string
  confirmedReuse: boolean
  /** The variations on screen: one with no `variations/{id}` document (settings copies only) still counts. */
  screenRows: Variation[]
  role: VariationNumberChangeAsk['role']
  managesJob: boolean
  actor: { uid: string; name: string }
  notifyUserIds?: string[]
}): Promise<{ id: string; from: string; to: string; copiesFailed: boolean }> {
  if (!db) throw new Error('Firestore not configured')
  const ask: VariationNumberChangeAsk = {
    typed: input.typed,
    variationId: input.variationId,
    confirmedReuse: input.confirmedReuse,
    role: input.role,
    managesJob: input.managesJob,
  }
  // Every variation of the job as stored, removed included (a failed read throws: nothing is decided from a partial
  // list).
  let currentSnap = await getDocs(jobVariationsServerQuery(input.organizationId, input.parentId))
  if (!currentSnap.docs.some((entry) => entry.id.toLowerCase() === input.variationId.toLowerCase())) {
    // Only its settings copies: its document is created from them first.
    const created = await createFromSettingsCopies(input.organizationId, input.parentId, [input.variationId]).catch(() => 0)
    if (created > 0) currentSnap = await getDocs(jobVariationsServerQuery(input.organizationId, input.parentId))
  }
  const current = new Map<string, Record<string, unknown>>()
  for (const entry of currentSnap.docs) current.set(entry.id, entry.data() as Record<string, unknown>)
  const ids = new Set([...current.keys()].map((id) => id.toLowerCase()))
  const screenOnly = input.screenRows.filter((row) => row.id && !ids.has(row.id.toLowerCase()))
  const targetId = [...current.keys()].find((id) => id.toLowerCase() === input.variationId.toLowerCase())
  const trackerDoc = trackerRef(input.organizationId, input.parentId)
  const trackerNow = await getDoc(trackerDoc)
  const trackerStoredNow = trackerFromFirestore(input.parentId, trackerNow.exists() ? (trackerNow.data() as Record<string, unknown>) : undefined)
  const now = Timestamp.now()
  const stamp = { updatedAt: now, updatedByUid: input.actor.uid, ...(writeMetadataFields(input.actor.uid, 'web') ?? {}) }
  // The instant answer on the stored copies (throws on a refusal or an unanswered question).
  const readRows = [...[...current.entries()].map(([id, data]) => variationFromFirestore(id, data)), ...screenOnly]
  const number = variationNumberChangeAnswer({ ...ask, variationId: targetId ?? input.variationId }, readRows, trackerStoredNow)
  const preview = targetId
    ? variationNumberChangeWriteFields({
        stored: current.get(targetId),
        variationId: targetId,
        variations: readRows.map(variationNumberChangeRow),
        tracker: { prefix: trackerStoredNow.prefix, padding: trackerStoredNow.padding },
        number,
        at: now,
        byUid: input.actor.uid,
        platform: 'web',
      })
    : null
  if (targetId && preview?.clearStaleLockFirst) await clearStaleNumberLock(input.organizationId, targetId, stamp)

  const storedIds = [...current.keys()]
  const logRef = settingsLogRef(input.organizationId, input.parentId)
  type NumberSave = {
    id: string
    writes: ReturnType<typeof variationNumberChangeWrites>
    stored: Record<string, unknown>
    rows: ReturnType<typeof variationNumberChangeRow>[]
    tracker: { prefix: string; padding: number }
  }
  let written: NumberSave | null = null
  const copyWrites = (save: NumberSave, item: Record<string, unknown> | null) =>
    variationRenumberCopyWrites({
      variationId: save.id,
      stored: save.stored,
      set: save.writes.variationSet,
      item,
      actorUserId: input.actor.uid,
      atMs: now.toMillis(),
      numberChange: { variations: save.rows, tracker: save.tracker },
    })
  const { result: outcome, logSaved } = await savingWithLog((full) => runTransaction(db!, async (transaction): Promise<NumberSave> => {
    const trackerSnap = await transaction.get(trackerDoc)
    const log = logRead(await transaction.get(logRef))
    const snaps = await Promise.all(storedIds.map((id) => transaction.get(variationRef(input.organizationId, id))))
    const stored = new Map<string, Record<string, unknown>>()
    snaps.forEach((snap, index) => {
      if (snap.exists()) stored.set(storedIds[index], snap.data() as Record<string, unknown>)
    })
    // Run again after its own save went through (`isOwnSave`): that save stands.
    if (written && isOwnSave(stored.get(written.id), written.writes.variationSet, now, input.actor.uid)) return written
    // Rulebook 1.168.0: a variation added since the list above was read counts too.
    const known = [...storedIds, ...screenOnly.map((row) => row.id)]
    const alsoSaved = [...screenOnly, ...(await rowsSavedSince(input.organizationId, input.parentId, log, known))]
    const trackerData = trackerSnap.exists() ? (trackerSnap.data() as Record<string, unknown>) : null
    const writes = variationNumberChangeWrites({
      ask,
      stored,
      parse: variationFromFirestore,
      screenOnly: alsoSaved,
      trackerData,
      tracker: trackerFromFirestore(input.parentId, trackerData ?? undefined),
      parentId: input.parentId,
      parentType: input.parentType,
      actorUid: input.actor.uid,
      at: now,
    })
    const id = storedIds.find((key) => key.toLowerCase() === input.variationId.toLowerCase()) as string
    transaction.update(variationRef(input.organizationId, id), writes.variationSet)
    if (writes.tracker.create) transaction.set(trackerDoc, writes.tracker.set)
    else transaction.update(trackerDoc, firestoreUpdateFields(writes.tracker))
    const tracker = trackerFromFirestore(input.parentId, trackerData ?? undefined)
    const save: NumberSave = {
      id,
      writes,
      stored: stored.get(id) as Record<string, unknown>,
      // The rows and tracker this transaction read, for the settings copy's write (1.108.0 `variations`, `tracker`).
      rows: [...[...stored.entries()].map(([key, data]) => variationFromFirestore(key, data)), ...alsoSaved].map(variationNumberChangeRow),
      tracker: { prefix: tracker.prefix, padding: tracker.padding },
    }
    const { log: entry } = copyWrites(save, null)
    if (entry) writeLogIn(transaction, input.organizationId, input, log, [entry], full)
    written = save
    return save
  }))

  let copiesFailed = !logSaved
  const itemRef = itemCopyRef(input.organizationId, outcome.id)
  try {
    const item = await getDoc(itemRef)
    const copy = item.exists() ? copyWrites(outcome, item.data() as Record<string, unknown>).item : null
    if (copy) await updateDoc(itemRef, { ...firestoreSaveFields(copy), ...stamp })
  } catch (error) {
    copiesFailed = true
    console.error('[variations] a changed number\'s settings copy did not save', error)
  }
  const parentName = input.screenRows.find((row) => row.parentName)?.parentName
  await saveVariationNotices(
    input.organizationId,
    variationRenumberedNotices({
      organizationId: input.organizationId,
      parentId: input.parentId,
      parentName,
      actorName: input.actor.name,
      actorUserId: input.actor.uid,
      recipientUserIds: input.notifyUserIds || [],
    })
  ).catch(() => {})
  return { id: outcome.id, from: outcome.writes.from, to: outcome.writes.to, copiesFailed }
}

export async function removeEvidenceObject(storagePath: string): Promise<void> {
  if (!storage || !storagePath) return
  await deleteObject(ref(storage, storagePath)).catch(() => {})
}

export function nextSequenceLabel(existing: Variation[], tracker: VariationTracker): string {
  return nextFreeVoNumber(existing, tracker.prefix, tracker.padding)
}

export function formatSequence(sequence: number, tracker: VariationTracker): string {
  return formatVoNumber(sequence, tracker.prefix, tracker.padding)
}
