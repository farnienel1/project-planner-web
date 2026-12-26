/**
 * Saves a NEW document that the security rules let an app add but never change (an annual leave adjustment, a saved
 * report). When the server's answer is lost, Firestore sends the write again and the rules refuse the second one, so a
 * refusal alone never means "not saved": the server's copy is read, and the rulebook says what it means
 * (`newRecordSaveOutcome`).
 *
 * The id is made here once for `form` and kept until the answer was shown, so pressing again writes the same document and
 * never a second one. An answer that comes after the wait and that nobody saw is kept with it: the next press gets that
 * answer and writes nothing. Kept in memory: a page that is loaded again starts with a new id.
 */
import { collection, doc, getDocFromServer, getDocsFromServer, query, setDoc, where, type DocumentSnapshot } from 'firebase/firestore'
import {
  CLAIM_REPORT_NOT_SAVED_MESSAGE,
  CLAIM_REPORT_UNKNOWN_MESSAGE,
  newRecordSaveOutcome,
  type NewRecordOutcome,
  type ServerCopy,
} from '@/lib/canonical'
import { withTimeout } from '@/lib/client/withTimeout'
import { auth, db } from '@/lib/firebase/config'
import { newUppercaseUuid } from '@/lib/ios-parity/uuid'
import { WRITE_CONFIRM_TIMEOUT_MS } from '@/lib/works/watchWrite'

export type NewRecordResult = {
  outcome: NewRecordOutcome
  id: string
  /** The fields the server has, when they were read (`otherSaved`: what the earlier press saved). */
  stored: Record<string, unknown> | null
  /** The kept answer to an earlier press (rulebook §1): this press wrote nothing. */
  kept?: boolean
}

/** A form's document: its id until the answer is known and somebody saw it. `late`: an answer that nobody has seen yet. */
type OpenForm = { id: string; late?: { fields: Record<string, unknown>; until: number } }

const openForms = new Map<string, OpenForm>()

/** `read`: a copy from the server, or why there is none. */
export async function serverCopyOf(read: () => Promise<DocumentSnapshot | null | undefined>): Promise<ServerCopy> {
  try {
    const snap = await read()
    if (!snap?.exists()) return { state: 'missing', unsent: snap?.metadata?.hasPendingWrites === true }
    return { state: 'found', fields: snap.data() as Record<string, unknown>, unsent: snap.metadata?.hasPendingWrites === true }
  } catch (error) {
    return { state: (error as { code?: unknown } | null)?.code === 'permission-denied' ? 'refused' : 'unreached' }
  }
}

export async function saveNewRecord(input: {
  /** What this form makes: the same words are the same document until its answer was shown. */
  form: string
  /** `organizations/{orgId}/{collection}`. */
  collectionPath: string
  /** The rulebook's fields: written, and compared with what the server has. */
  sent: Record<string, unknown>
  /** The server times and write metadata written with them. */
  extra: Record<string, unknown>
  /** The rules show these documents only to a query on the person they are about, not one that is missing by its id. */
  readBy?: { field: string; value: string }
  /** The answer came after the wait: called once, when it is known. True when the person was shown it. */
  onLater?: (result: NewRecordResult) => boolean
  /** How long a late answer nobody saw is kept for the next press. Left out: until that press, or the page is loaded again. */
  keepLateMs?: number
  timeoutMs?: number
}): Promise<NewRecordResult> {
  const form = `${auth?.currentUser?.uid ?? ''}|${input.collectionPath}|${input.form}`
  const before = openForms.get(form)
  const open: OpenForm = before && !(before.late && Date.now() >= before.late.until) ? before : { id: newUppercaseUuid() }
  openForms.set(form, open)
  const { id } = open
  const ref = doc(db, input.collectionPath, id)
  const shown = () => {
    if (openForms.get(form) === open) openForms.delete(form)
  }
  /** What this press shows. Once it is known, the next press is a new document. */
  const answer = (result: NewRecordResult): NewRecordResult => {
    const { late } = open
    const told: NewRecordResult =
      result.outcome === 'unknown' && late
        ? { outcome: newRecordSaveOutcome({ sent: input.sent, read: { state: 'found', fields: late.fields } }), id, stored: late.fields, kept: true }
        : result
    if (told.outcome !== 'unknown') shown()
    return told
  }
  const notKnown: NewRecordResult = { outcome: 'unknown', id, stored: null }
  if (open.late) return answer(notKnown)
  const { readBy } = input
  const look = async (): Promise<NewRecordResult> => {
    const read = await serverCopyOf(async () => {
      if (!readBy) return getDocFromServer(ref)
      const found = await getDocsFromServer(query(collection(db, input.collectionPath), where(readBy.field, '==', readBy.value)))
      return found.docs.find((row) => row.id === id)
    })
    return { outcome: newRecordSaveOutcome({ sent: input.sent, read }), id, stored: read.fields ?? null }
  }
  let write: Promise<void>
  try {
    write = setDoc(ref, { ...input.sent, ...input.extra })
  } catch {
    // The SDK would not take it, so it never left this device.
    return answer({ outcome: 'notSaved', id, stored: null })
  }
  const settled = write.then((): NewRecordResult => ({ outcome: 'saved', id, stored: null }), look)
  try {
    return answer(await withTimeout(settled, input.timeoutMs ?? WRITE_CONFIRM_TIMEOUT_MS, 'new-record'))
  } catch {
    void settled.then((result) => {
      if (result.outcome === 'unknown') return
      if (result.outcome === 'notSaved') shown()
      else open.late = { fields: result.stored ?? input.sent, until: Date.now() + (input.keepLateMs ?? Infinity) }
      if (input.onLater?.(result)) shown()
    })
    return answer(notKnown)
  }
}

/**
 * Saves somebody's own report, the frozen copy that is written once and read by its `userId` (`overtimeReports`,
 * `payeClaimReports`), and gives its id. The same report pressed again before its answer was shown is the same document.
 * Throws the words to show when it was not saved, or when that is not known yet.
 */
export async function saveOwnReport(input: {
  organizationId: string
  collectionName: string
  snapshot: { userId: string }
  extra: Record<string, unknown>
}): Promise<string> {
  const { outcome, id } = await saveNewRecord({
    form: JSON.stringify(input.snapshot),
    collectionPath: `organizations/${input.organizationId}/${input.collectionName}`,
    sent: { ...input.snapshot },
    extra: input.extra,
    readBy: { field: 'userId', value: input.snapshot.userId },
  })
  if (outcome === 'unknown') throw new Error(CLAIM_REPORT_UNKNOWN_MESSAGE)
  if (outcome === 'notSaved') throw new Error(CLAIM_REPORT_NOT_SAVED_MESSAGE)
  return id
}
