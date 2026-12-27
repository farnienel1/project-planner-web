/**
 * Rulebook 1.30.0 §26: PAYE price work, expenses and personal site audits — web reads and writes. Every rule is in
 * `@/lib/canonical` (payeClaims.ts, personalSiteAudits.ts); this file only turns the rulebook's write fields into
 * Firestore and Storage calls. Online only. Evidence and audit photos are stored by path; screens fetch them with
 * `getDownloadURL`, so the Storage rules decide who sees them.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref } from 'firebase/storage'
import { fetchStoredFile } from '@/lib/firebase/storageFileFetch'
import {
  EXPENSE_ITEMS_COLLECTION,
  PAYE_CLAIM_REPORTS_COLLECTION,
  PERSONAL_SITE_AUDITS_COLLECTION,
  PRICE_WORK_ITEMS_COLLECTION,
  PAYE_CLAIM_REVIEWS_COLLECTION,
  parsePayeClaimReviewDocument,
  type PayeClaimReviewRecord,
  claimEvidenceRemoved,
  expenseUpdateWriteFields,
  expenseValidationError,
  expenseWriteFields,
  priceWorkUpdateWriteFields,
  parseExpenseDocument,
  parsePayeClaimReportDocument,
  parsePersonalSiteAuditDocument,
  parsePriceWorkDocument,
  parseTimesheetEntries,
  payeClaimEvidencePath,
  payeClaimEvidenceToDelete,
  payeClaimReportSnapshot,
  personalSiteAuditEvidence,
  personalSiteAuditImagePath,
  personalSiteAuditValidationError,
  personalSiteAuditWriteFields,
  priceWorkValidationError,
  priceWorkWriteFields,
  writeMetadataFields,
  type ExpenseDraft,
  type ExpenseItem,
  type LineManagerRosterPerson,
  type LineManagerSubject,
  type PayeClaimEvidence,
  type PayeClaimEvidenceKind,
  type PayeClaimItem,
  type PayeClaimKind,
  type PayeClaimReportSnapshot,
  type PersonalSiteAudit,
  type PersonalSiteAuditDraft,
  type PriceWorkDraft,
  type PriceWorkItem,
  type TimesheetEntriesDocument,
  recordDatesOffCalendar,
  STORED_DATE_UNREAD_MESSAGE,
} from '@/lib/canonical'
import { auth, db, storage } from '@/lib/firebase/config'
import { listenToList } from '@/lib/firebase/firstAnswer'
import { saveOwnReport } from '@/lib/firebase/newRecordWrite'
import { uploadFile } from '@/lib/firebase/storageUtils'
import { isUuidString } from '@/lib/ios-parity/uuid'
import { listenRows } from '@/lib/overtime/overtimeData'
import { fileExtension } from '@/lib/security/uploadLimits'
import { timesheetClaimSheetsFromDocs, type TimesheetClaimSheet } from '@/lib/payeClaims/timesheetClaimSheets'

function uid(): string {
  return auth?.currentUser?.uid || ''
}

function metadata(): Record<string, unknown> {
  return { ...(writeMetadataFields(uid(), 'web') ?? {}), updatedAt: serverTimestamp() }
}

const COLLECTION: Record<PayeClaimKind, string> = { priceWork: PRICE_WORK_ITEMS_COLLECTION, expense: EXPENSE_ITEMS_COLLECTION }

/** An item whose day is on no calendar: the screen adds up and reports these, so it says so instead of leaving it out. */
const unreadDates = (kind: PayeClaimKind, docs: ReadonlyArray<{ data: () => Record<string, unknown> }>) =>
  docs.some((row) => recordDatesOffCalendar(COLLECTION[kind], row.data()))

/** An item is only ever added under a login, never under the id an invitation had before it was accepted (a UUID). */
const wasALogin = (id: string) => !isUuidString(id)

/**
 * Rulebook 1.32.0 (`overtimePersonIds`): live items of one person under every id they go by, one `userId ==` query per
 * id, merged. The first id is the person's users id. 1.33.0: and the items stamped with it (`personUserId`, written on
 * create and by the backfill), the query the read rules allow the line manager for an item filed under another of the
 * person's ids.
 *
 * `answered`: the server has answered for every one of them, so a total misses nothing that can be read. The security
 * rules refuse some of the others (a person's own page may read their present login only): that counts as an answer, and
 * `refused` says it when items may be missing for it. Any other failure, and an item whose day is on no calendar, goes to
 * `onError`, and the list is not `answered`.
 */
export function listenPersonPayeClaims(
  organizationId: string,
  userIds: ReadonlyArray<string>,
  kind: PayeClaimKind,
  timeZone: string,
  onChange: (rows: PayeClaimItem[], reads: { answered: boolean; refused: boolean }) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const ids = Array.from(new Set(userIds.filter(Boolean)))
  const stamped = `personUserId:${ids[0]}`
  const queries = ids.map((id) => ({ key: id, field: 'userId', id }))
  if (ids[0]) queries.push({ key: stamped, field: 'personUserId', id: ids[0] })
  const byKey = new Map<string, PayeClaimItem[]>()
  const answers = new Map<string, 'read' | 'refused'>()
  const emit = () => {
    const seen = new Set<string>()
    const rows = queries.flatMap(({ key }) => byKey.get(key) ?? []).filter((row) => !seen.has(row.id) && seen.add(row.id))
    onChange(rows, {
      answered: answers.size === queries.length,
      refused: answers.get(stamped) === 'refused' && ids.some((id) => answers.get(id) === 'refused' && wasALogin(id)),
    })
  }
  const stops = queries.map(({ key, field, id }) => {
    let offCalendar = false
    return listenRows(
      query(collection(db, 'organizations', organizationId, COLLECTION[kind]), where(field, '==', id)),
      (docs) => {
        offCalendar = unreadDates(kind, docs)
        if (offCalendar) {
          answers.delete(key)
          return onError?.(new Error(STORED_DATE_UNREAD_MESSAGE))
        }
        byKey.set(
          key,
          docs.map((row) =>
            kind === 'priceWork'
              ? parsePriceWorkDocument(row.id, row.data(), { timeZone, organizationId })
              : parseExpenseDocument(row.id, row.data(), { timeZone, organizationId })
          )
        )
        emit()
      },
      (state) => {
        if (state !== 'read' || offCalendar || answers.get(key) === 'read') return
        answers.set(key, 'read')
        emit()
      },
      (error) => {
        byKey.delete(key)
        if (key !== ids[0] && (error as { code?: unknown }).code === 'permission-denied') {
          answers.set(key, 'refused')
          return emit()
        }
        answers.delete(key)
        onError?.(error)
      }
    )
  })
  return () => stops.forEach((stop) => stop())
}

function dedupeReviews(rows: PayeClaimReviewRecord[]): PayeClaimReviewRecord[] {
  const seen = new Set<string>()
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
}

/** Rulebook 1.32.0 §26: live reviews of one person's price work and expenses (every id they go by; refusals left out). */
export function listenPayeClaimReviews(
  organizationId: string,
  userIds: ReadonlyArray<string>,
  onChange: (rows: PayeClaimReviewRecord[]) => void
): Unsubscribe {
  const ids = Array.from(new Set(userIds.filter(Boolean)))
  const byId = new Map<string, PayeClaimReviewRecord[]>()
  // 1.33.0: a review of an item filed under another of the person's ids carries `personUserId` (the person's users id);
  // the line manager reads those through that field, so it is one more query beside the `userId` ones.
  const queries = ids.map((id) => ({ key: id, field: 'userId' }))
  if (ids[0]) queries.push({ key: `personUserId:${ids[0]}`, field: 'personUserId' })
  const keys = queries.map((row) => row.key)
  const stops = queries.map(({ key: id, field }) =>
    listenToList(
      query(collection(db, 'organizations', organizationId, PAYE_CLAIM_REVIEWS_COLLECTION), where(field, '==', field === 'userId' ? id : ids[0])),
      (snap) => {
        byId.set(id, snap.docs.map((row) => parsePayeClaimReviewDocument(row.id, row.data())))
        onChange(dedupeReviews(keys.flatMap((key) => byId.get(key) ?? [])))
      },
      () => {
        byId.set(id, [])
        onChange(dedupeReviews(keys.flatMap((key) => byId.get(key) ?? [])))
      }
    )
  )
  return () => stops.forEach((stop) => stop())
}

/**
 * Rulebook 1.32.0 §26: Approve — every review of `payeClaimReviewWrites` in one batch, fields as given (1.33.0: including
 * `personUserId` on an item filed under another of the person's ids, so the line manager's review is allowed).
 */
export async function savePayeClaimReviews(organizationId: string, writes: ReadonlyArray<{ docId: string; fields: Record<string, unknown> }>): Promise<void> {
  if (writes.length === 0) return
  const batch = writeBatch(db)
  for (const write of writes) {
    batch.set(doc(db, 'organizations', organizationId, PAYE_CLAIM_REVIEWS_COLLECTION, write.docId), {
      ...write.fields,
      reviewedAt: serverTimestamp(),
      ...metadata(),
    })
  }
  await batch.commit()
}

/** Live saved report copies of one person. */
export function listenPayeClaimReports(
  organizationId: string,
  userId: string,
  onChange: (rows: Array<ReturnType<typeof parsePayeClaimReportDocument>>) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'organizations', organizationId, PAYE_CLAIM_REPORTS_COLLECTION), where('userId', '==', userId))
  return listenToList(
    q,
    (snap) => onChange(snap.docs.map((row) => parsePayeClaimReportDocument(row.id, row.data()))),
    (error) => onError?.(error)
  )
}

/** Uploads one evidence file into the signed-in person's claim folder and returns its evidence entry. */
export async function uploadClaimEvidence(input: {
  organizationId: string
  file: Blob
  name: string
  contentType: string
  kind: PayeClaimEvidenceKind
  auditId?: string | null
}): Promise<PayeClaimEvidence> {
  const me = uid()
  // The object name follows the uploaded bytes: a redrawn photo is a JPEG (rulebook §24 object names).
  const extension =
    input.contentType === 'application/pdf'
      ? 'pdf'
      : input.contentType === 'image/jpeg'
        ? 'jpg'
        : input.contentType === 'image/png'
          ? 'png'
          : fileExtension(input.name) || 'jpg'
  const path = payeClaimEvidencePath({ organizationId: input.organizationId, userId: me, unixMs: Date.now(), extension })
  if (!path) throw new Error('You must be signed in to upload evidence.')
  await uploadFile(path, input.file, input.contentType)
  return { path, name: input.name, kind: input.kind, contentType: input.contentType, auditId: input.auditId ?? null }
}

/** Add Price Work: validated and shaped by `priceWorkWriteFields`; refused (with the rulebook message) otherwise. */
export async function addPriceWork(input: {
  organizationId: string
  draft: PriceWorkDraft
  person: LineManagerSubject
  roster: ReadonlyArray<LineManagerRosterPerson>
  currency: string
}): Promise<string> {
  const me = uid()
  const context = { person: input.person, roster: input.roster, organizationId: input.organizationId }
  const error = priceWorkValidationError(input.draft, context)
  if (error) throw new Error(error)
  const fields = priceWorkWriteFields({ userId: me, draft: input.draft, ...context, currency: input.currency })
  if (!fields) throw new Error('This price work cannot be added.')
  const created = await addDoc(collection(db, 'organizations', input.organizationId, PRICE_WORK_ITEMS_COLLECTION), {
    ...fields,
    createdAt: serverTimestamp(),
    ...metadata(),
  })
  return created.id
}

/** Add Expense: needs at least one piece of evidence (`expenseValidationError`). */
export async function addExpense(input: { organizationId: string; draft: ExpenseDraft; currency: string }): Promise<string> {
  const me = uid()
  const error = expenseValidationError(input.draft, { organizationId: input.organizationId, userId: me })
  if (error) throw new Error(error)
  const fields = expenseWriteFields({ userId: me, draft: input.draft, currency: input.currency, organizationId: input.organizationId })
  if (!fields) throw new Error('This expense cannot be added.')
  const created = await addDoc(collection(db, 'organizations', input.organizationId, EXPENSE_ITEMS_COLLECTION), {
    ...fields,
    createdAt: serverTimestamp(),
    ...metadata(),
  })
  return created.id
}

/**
 * Deletes the person's own just-uploaded claim files that `payeClaimEvidenceToDelete` allows (inside the §24 undo
 * window); the rest are kept. Failures are ignored (the file is then kept, as §24 says).
 */
/**
 * Rulebook 1.45.0 §8: deletes claim files a timesheet save removed, as `timesheetEntryEvidenceToDelete` chose them (the
 * viewer's own uploads within the §24 undo window). Failures are ignored (the file is then kept).
 */
export async function deleteOwnClaimFiles(paths: ReadonlyArray<string>): Promise<void> {
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)))
}

export async function discardClaimEvidence(organizationId: string, evidence: ReadonlyArray<Pick<PayeClaimEvidence, 'path'>>): Promise<void> {
  const paths = payeClaimEvidenceToDelete(evidence, { organizationId, viewerUserId: uid(), nowMs: Date.now() })
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)))
}

/**
 * Rulebook 1.45.0 §26: Save changes on one of the person's own items — the rulebook's partial update
 * (`priceWorkUpdateWriteFields` / `expenseUpdateWriteFields`: validated as a new item, only changed fields, never
 * `userId`, `createdBy`, `personUserId` or the currency). The security rules accept the person's update of an item filed
 * under their own uid. Evidence the edit removed is deleted only inside the §24 undo window; the rest is kept.
 */
export async function updatePayeClaim(input: {
  organizationId: string
  item: PayeClaimItem
  draft: PriceWorkDraft & ExpenseDraft
  person?: LineManagerSubject
  roster?: ReadonlyArray<LineManagerRosterPerson>
}): Promise<void> {
  const me = uid()
  const write =
    input.item.kind === 'priceWork'
      ? priceWorkUpdateWriteFields({ item: input.item, userId: me, draft: input.draft, person: input.person, roster: input.roster, organizationId: input.organizationId })
      : expenseUpdateWriteFields({ item: input.item, userId: me, draft: input.draft, organizationId: input.organizationId })
  if (!write) {
    const message =
      input.item.kind === 'priceWork'
        ? priceWorkValidationError(input.draft, { person: input.person, roster: input.roster, organizationId: input.organizationId })
        : expenseValidationError(input.draft, { organizationId: input.organizationId, userId: me })
    throw new Error(message || 'Only the person who added it can change it.')
  }
  if (Object.keys(write.set).length === 0) return
  await updateDoc(doc(db, 'organizations', input.organizationId, COLLECTION[input.item.kind], input.item.id), { ...write.set, ...metadata() })
  await discardClaimEvidence(input.organizationId, claimEvidenceRemoved(input.item.evidence, (input.draft.evidence || []) as PayeClaimEvidence[]))
}

/** The person removes one of their own items; evidence uploaded within the undo window goes too, the rest is kept (§24). */
export async function removePayeClaim(organizationId: string, item: Pick<PayeClaimItem, 'kind' | 'id' | 'evidence'>): Promise<void> {
  await deleteDoc(doc(db, 'organizations', organizationId, COLLECTION[item.kind], item.id))
  await discardClaimEvidence(organizationId, item.evidence)
}

/** Deletes the owner's just-uploaded personal audit photos after a refused save (uploader undo window). */
export async function discardPersonalAuditPhotos(paths: ReadonlyArray<string>): Promise<void> {
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path)).catch(() => undefined)))
}

/** Generate price work / expenses report: saves the frozen copy (written once, `saveOwnReport`) and returns it with its id. */
export async function savePayeClaimReport(input: {
  organizationId: string
  kind: PayeClaimKind
  userId: string
  userName: string
  companyName: string
  currency: string
  rangeStart: string
  rangeEnd: string
  items: ReadonlyArray<PriceWorkItem | ExpenseItem>
}): Promise<PayeClaimReportSnapshot & { id: string }> {
  const snapshot = payeClaimReportSnapshot({ ...input, generatedBy: uid() })
  const id = await saveOwnReport({
    organizationId: input.organizationId,
    collectionName: PAYE_CLAIM_REPORTS_COLLECTION,
    snapshot,
    extra: { generatedAt: serverTimestamp(), ...metadata() },
  })
  return { ...snapshot, id }
}

/**
 * A self-employed person's timesheets (`settings/timesheet_*`) under every id they go by (`userIds`, `personIdSet`; the
 * first is their users id), one `userId ==` query per id, merged by document id and read through
 * `parseTimesheetEntries` with all of those ids as the owner's (rulebook 1.45.0, guardrail 1). A refused read under
 * another id is left out; a refused read under the first id fails the load.
 */
export async function loadTimesheetClaimSheets(
  organizationId: string,
  userIds: string | ReadonlyArray<string>,
  timeZone: string
): Promise<TimesheetClaimSheet[]> {
  const ids = Array.from(new Set((typeof userIds === 'string' ? [userIds] : userIds).filter(Boolean)))
  const reads = await Promise.all(
    ids.map(async (id, index) => {
      try {
        const snap = await getDocs(query(collection(db, 'organizations', organizationId, 'settings'), where('userId', '==', id)))
        return snap.docs.map((row) => ({ id: row.id, data: row.data() as Record<string, unknown> }))
      } catch (error) {
        if (index === 0) throw error
        return []
      }
    })
  )
  if (reads.flat().some((row) => recordDatesOffCalendar('settings', row.data))) throw new Error(STORED_DATE_UNREAD_MESSAGE)
  return timesheetClaimSheetsFromDocs(reads.flat(), ids, timeZone)
}

/** A download URL for a stored path (the Storage rules decide who may read it). */
export async function storedFileUrl(path: string): Promise<string> {
  return getDownloadURL(ref(storage, path))
}

/** The bytes of a stored file, for the report PDF. */
export async function storedFileBytes(path: string): Promise<Uint8Array> {
  const response = await fetchStoredFile(await getDownloadURL(ref(storage, path)))
  if (!response.ok) throw new Error(`The file could not be read (${response.status}).`)
  return new Uint8Array(await response.arrayBuffer())
}

// MARK: - Personal site audits

/** Live personal site audits of the signed-in person only (`ownerUserId ==`; nobody else can read them). */
export function listenPersonalSiteAudits(
  organizationId: string,
  ownerUserId: string,
  timeZone: string,
  onChange: (rows: PersonalSiteAudit[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'organizations', organizationId, PERSONAL_SITE_AUDITS_COLLECTION), where('ownerUserId', '==', ownerUserId))
  return listenToList(
    q,
    (snap) => onChange(snap.docs.map((row) => parsePersonalSiteAuditDocument(row.id, row.data(), { timeZone }))),
    (error) => onError?.(error)
  )
}

/** Uploads one personal audit photo into the owner's folder and returns its path. */
export async function uploadPersonalAuditPhoto(organizationId: string, auditId: string, file: Blob, name: string): Promise<string> {
  const path = personalSiteAuditImagePath({
    organizationId,
    ownerUserId: uid(),
    auditId,
    unixMs: Date.now(),
    extension: fileExtension(name) || 'jpg',
  })
  if (!path) throw new Error('You must be signed in to upload photos.')
  await uploadFile(path, file, file.type)
  return path
}

/** Create Personal Site Audit (`personalSiteAuditWriteFields`); the document id is the one its photos were filed under. */
export async function savePersonalSiteAudit(
  organizationId: string,
  auditId: string,
  draft: PersonalSiteAuditDraft,
  options?: { createdAtMs?: number | null }
): Promise<void> {
  const me = uid()
  const error = personalSiteAuditValidationError(draft, { organizationId, ownerUserId: me })
  if (error) throw new Error(error)
  const fields = personalSiteAuditWriteFields({ ownerUserId: me, draft, organizationId })
  if (!fields) throw new Error('This audit cannot be saved.')
  await setDoc(doc(db, 'organizations', organizationId, PERSONAL_SITE_AUDITS_COLLECTION, auditId), {
    ...fields,
    // The outbox passes the audit's own created time, so a save written again (a check that could not answer) keeps it.
    createdAt:
      options?.createdAtMs != null && Number.isFinite(options.createdAtMs) && options.createdAtMs > 0
        ? Timestamp.fromMillis(options.createdAtMs)
        : serverTimestamp(),
    ...metadata(),
  })
}

/**
 * Whether `personalSiteAudits/{auditId}` is already saved, read from the server (the outbox's "saved already?" check
 * before a save or Retry, and before Discard deletes photos). Asked as the owner's query (`ownerUserId ==` the signed-in
 * person), never as a plain get: the read rule is owner only (`resource.data.ownerUserId`), and the rules
 * deployed before rulebook 1.110.0 refuse a get of an audit that does not exist yet — the refusal that kept every
 * personal audit "Not sent" (owner report 7 Dec). Throws when the server cannot be reached.
 */
export async function personalSiteAuditSavedOnServer(organizationId: string, auditId: string, ownerUserId: string): Promise<boolean> {
  const owner = String(ownerUserId || '').trim()
  const id = String(auditId || '').trim()
  if (!owner || !id) throw new Error('Sign in as the person who made this audit, then retry.')
  // Ordered by id from this id, one row: a document-id equality filter would be read as a get of this one document
  // and refused the same way. Equality plus the id order is served by the single-field index; no composite index.
  const snap = await getDocsFromServer(
    query(
      collection(db, 'organizations', organizationId, PERSONAL_SITE_AUDITS_COLLECTION),
      where('ownerUserId', '==', owner),
      orderBy(documentId()),
      startAt(id),
      limit(1)
    )
  )
  return snap.docs.some((row) => row.id === id)
}

/** Attach a personal site audit: upload its frozen PDF copy into the claim folder and return the evidence entry. */
export async function attachPersonalAuditCopy(organizationId: string, audit: PersonalSiteAudit, pdfBytes: Uint8Array): Promise<PayeClaimEvidence> {
  const evidence = await uploadClaimEvidence({
    organizationId,
    file: new Blob([pdfBytes as BlobPart], { type: 'application/pdf' }),
    name: 'audit.pdf',
    contentType: 'application/pdf',
    kind: 'personalSiteAudit',
    auditId: audit.id,
  })
  return personalSiteAuditEvidence(audit, evidence.path)
}
