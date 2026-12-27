/**
 * Rulebook 1.29.0 §25: PAYE overtime — web reads and writes. Every rule is in `@/lib/canonical` (payeOvertime.ts,
 * payePayrun.ts); this file only maps web rows to the rulebook inputs and turns the rulebook's write fields into
 * Firestore calls. Online only (web has no offline mode).
 */
import {
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import {
  noticePersonName,
  personSignatureName,
  bookingHoursChangedNotice,
  BOOKING_TOMBSTONE_COLLECTION,
  OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE,
  OVERTIME_REQUEST_REVIEWED_TYPE,
  OVERTIME_REQUEST_SUBMITTED_TYPE,
  bookingHoursChangedRecipients,
  jobManagerIds,
  normalizeDocumentId,
  overtimeDeciderIsLineManager,
  overtimeBookingFingerprint,
  overtimeDirectWrites,
  overtimeLineIsStale,
  overtimeRequestRecipients,
  overtimeRequestSubmittedMessage,
  overtimeRequestWithdrawWriteFields,
  overtimeRequestWriteFields,
  overtimeRequestsSuperseded,
  overtimeReturnWrites,
  overtimeReturnedMessage,
  overtimeReturnedRecipients,
  overtimeReportSnapshot,
  parseBookingDocument,
  parseManagerSiteBookingDocument,
  overtimeReportsNewestFirst,
  parseOvertimeReportDocument,
  parseOvertimeRequestDocument,
  parseOvertimeReviewDocument,
  writeMetadataFields,
  type OvertimeBookingInput,
  type OvertimeDecision,
  type OvertimeLine,
  type OvertimeOrganization,
  type OvertimeReadState,
  type OvertimeReportReads,
  type OvertimeReportSnapshot,
  type OvertimeRequestLine,
  type OvertimeRequestRecord,
  type OvertimeReviewRecord,
  recordDatesOffCalendar,
  STORED_DATE_UNREAD_MESSAGE,
} from '@/lib/canonical'
import { auth, db } from '@/lib/firebase/config'
import { waitsForServer } from '@/lib/firebase/firstAnswer'
import { saveOwnReport } from '@/lib/firebase/newRecordWrite'
import { isMetadataOnlySnapshot } from '@/lib/firebase/orgCollectionMerge'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { notifyBookingDocumentCancelled } from '@/lib/notifications/bookingCancelledNotices'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { Booking, Project, User } from '@/types'

function uid(): string {
  return auth?.currentUser?.uid || ''
}

function metadata(): Record<string, unknown> {
  return { ...(writeMetadataFields(uid(), 'web') ?? {}), updatedAt: serverTimestamp() }
}

function jobLookup(projects: ReadonlyArray<Project>, smallWorks: ReadonlyArray<Project>) {
  const byId = new Map<string, Project>()
  for (const job of [...projects, ...smallWorks]) byId.set(String(job.id).toLowerCase(), job)
  return (id: string | null | undefined) => (id ? byId.get(String(id).toLowerCase()) : undefined)
}

/** Web bookings (labour and job-linked or own manager site bookings) → the rulebook's overtime inputs. */
export function overtimeBookingInputs(input: {
  bookings: ReadonlyArray<Booking>
  managerSiteBookings: ReadonlyArray<ManagerSiteBooking>
  projects: ReadonlyArray<Project>
  smallWorks: ReadonlyArray<Project>
  timeZone: string
}): OvertimeBookingInput[] {
  const job = jobLookup(input.projects, input.smallWorks)
  const labour = input.bookings
    .filter((booking) => booking.source !== 'manager')
    .map((booking) => {
      const row = job(booking.projectId)
      return {
        id: booking.id,
        collection: 'bookings',
        personId: booking.operativeId,
        dayKey: dayKeyInZone(new Date(booking.date), input.timeZone),
        timeSlot: String(booking.timeSlot),
        workStartTime: booking.workStartTime ?? null,
        workEndTime: booking.workEndTime ?? null,
        isBreakRemoved: booking.isBreakRemoved === true,
        otMultiplierOverride: booking.otMultiplierOverride ?? null,
        status: String(booking.status),
        jobId: booking.projectId,
        jobNumber: row?.jobNumber ?? '',
        jobName: row?.siteName ?? '',
      } satisfies OvertimeBookingInput
    })
  const manager = input.managerSiteBookings.map((booking) => {
    const row = job(booking.locationId)
    return {
      id: booking.id,
      collection: 'managerSiteBookings',
      personId: booking.userId,
      dayKey: dayKeyInZone(new Date(booking.date), input.timeZone),
      timeSlot: String(booking.timeSlot),
      workStartTime: booking.workStartTime ?? null,
      workEndTime: booking.workEndTime ?? null,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      jobId: booking.locationId ?? null,
      jobNumber: row?.jobNumber ?? '',
      jobName: row?.siteName ?? booking.customLocationName ?? '',
    } satisfies OvertimeBookingInput
  })
  return [...labour, ...manager]
}

/**
 * One listener: its rows whenever they change, and (`onRead`) how far it has come. Rows out of this tab's own memory may
 * be only some of them: they are given, but only the server's own answer counts as read (`overtimeReportCheck`).
 */
export function listenRows(
  source: Query,
  onRows: (rows: QueryDocumentSnapshot[]) => void,
  onRead?: (state: OvertimeReadState) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  let delivered = false
  return onSnapshot(
    source,
    { includeMetadataChanges: true },
    (snap) => {
      // An empty copy of this browser is not "none": nothing is given until the server has answered.
      if (waitsForServer({ rows: snap.docs.length, held: 0, fromCache: snap.metadata.fromCache, deliveredBefore: delivered })) return
      const metadataOnly = isMetadataOnlySnapshot({ documentChangeCount: snap.docChanges().length, deliveredBefore: delivered })
      delivered = true
      if (!metadataOnly) onRows(snap.docs)
      if (!snap.metadata.fromCache) onRead?.('read')
    },
    (error) => {
      onRead?.('failed')
      onError?.(error)
    }
  )
}

/** Live overtime requests: one person's (`userId`), or every request (admins only, `userId` null). */
export function listenOvertimeRequests(
  organizationId: string,
  userId: string | null,
  onChange: (rows: OvertimeRequestRecord[]) => void,
  onError?: (error: Error) => void,
  onRead?: (state: OvertimeReadState) => void
): Unsubscribe {
  const ref = collection(db, 'organizations', organizationId, 'overtimeRequests')
  const q = userId ? query(ref, where('userId', '==', userId)) : ref
  return listenRows(q, (rows) => onChange(rows.map((row) => parseOvertimeRequestDocument(row.id, row.data()))), onRead, onError)
}

/** Live approved lines of one person. */
export function listenOvertimeReviews(
  organizationId: string,
  userId: string,
  onChange: (rows: OvertimeReviewRecord[]) => void,
  onError?: (error: Error) => void,
  onRead?: (state: OvertimeReadState) => void
): Unsubscribe {
  const q = query(collection(db, 'organizations', organizationId, 'overtimeReviews'), where('userId', '==', userId))
  return listenRows(q, (rows) => onChange(rows.map((row) => parseOvertimeReviewDocument(row.id, row.data()))), onRead, onError)
}

/** Saved reports of one person (newest first). */
export function listenOvertimeReports(
  organizationId: string,
  userId: string,
  onChange: (rows: Array<ReturnType<typeof parseOvertimeReportDocument>>) => void,
  onRead?: (state: OvertimeReadState) => void
): Unsubscribe {
  const q = query(collection(db, 'organizations', organizationId, 'overtimeReports'), where('userId', '==', userId))
  return listenRows(q, (rows) => onChange(overtimeReportsNewestFirst(rows.map((row) => parseOvertimeReportDocument(row.id, row.data())))), onRead)
}

/**
 * Send for approval (a PAYE person with a line manager; rulebook 1.33.0 `overtimeSubmitReady` / `overtimeSubmitLines`
 * build `lines`): withdraws their pending requests every waiting line of which is sent again
 * (`overtimeRequestsSuperseded`) and creates the new one in one batch, then notifies the line managers and admins
 * (`overtimeRequestRecipients`, `overtimeRequestSubmittedMessage`).
 */
export async function sendOvertimeRequest(input: {
  organizationId: string
  requester: User
  users: ReadonlyArray<User>
  rangeStart: string
  rangeEnd: string
  lines: ReadonlyArray<OvertimeRequestLine>
  existing: ReadonlyArray<OvertimeRequestRecord>
  /** The requester's ids and bookings: lines on anyone else's booking are left out (`overtimeRequestWriteFields`). */
  personIds: ReadonlyArray<string>
  bookings: ReadonlyArray<OvertimeBookingInput>
}): Promise<string | null> {
  const fields = overtimeRequestWriteFields({
    userId: input.requester.id,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
    lines: input.lines,
    personIds: input.personIds,
    bookings: input.bookings,
  })
  if (!fields) return null
  const batch = writeBatch(db)
  const sentIds = input.lines.map((line) => line.bookingId)
  for (const id of overtimeRequestsSuperseded(input.existing, input.requester.id, sentIds)) {
    batch.update(doc(db, 'organizations', input.organizationId, 'overtimeRequests', id), {
      status: 'withdrawn',
      withdrawnAt: serverTimestamp(),
      ...metadata(),
    })
  }
  const ref = doc(collection(db, 'organizations', input.organizationId, 'overtimeRequests'))
  batch.set(ref, { ...fields, createdAt: serverTimestamp(), ...metadata() })
  await batch.commit()
  const recipients = overtimeRequestRecipients(rulebookPerson(input.requester, input.users), rulebookRoster(input.users))
  // Rulebook 1.134.0 (row 14): a person with no name saved is named by their email, never "Someone".
  const name = noticePersonName(input.requester)
  const notice = overtimeRequestSubmittedMessage({ requesterName: name, rangeStart: input.rangeStart, rangeEnd: input.rangeEnd })
  await Promise.all(
    recipients.map((userId) =>
      saveInboxNotification({
        organizationId: input.organizationId,
        type: OVERTIME_REQUEST_SUBMITTED_TYPE,
        title: notice.title,
        message: notice.message,
        userId,
        relatedId: ref.id,
        deepLinkUserId: input.requester.id,
        dayKey: input.rangeStart,
      }).catch(() => undefined)
    )
  )
  return ref.id
}

/** The person withdraws their pending request. */
export async function withdrawOvertimeRequest(organizationId: string, request: OvertimeRequestRecord): Promise<void> {
  const fields = overtimeRequestWithdrawWriteFields(request)
  if (!fields) return
  await updateDoc(doc(db, 'organizations', organizationId, 'overtimeRequests', request.id), {
    ...fields,
    withdrawnAt: serverTimestamp(),
    ...metadata(),
  })
}

function bookingInputFromDoc(
  collectionName: 'bookings' | 'managerSiteBookings',
  id: string,
  data: Record<string, unknown>,
  timeZone: string
): OvertimeBookingInput | null {
  if (collectionName === 'bookings') {
    const parsed = parseBookingDocument(id, data, { timeZone })
    if (!parsed.ok) return null
    const b = parsed.booking
    return {
      id,
      collection: 'bookings',
      personId: b.operativeId,
      dayKey: dayKeyInZone(new Date(b.dateMs), timeZone),
      timeSlot: b.timeSlot,
      workStartTime: b.workStartTime ?? null,
      workEndTime: b.workEndTime ?? null,
      isBreakRemoved: b.isBreakRemoved,
      otMultiplierOverride: b.otMultiplierOverride ?? null,
      status: b.status,
      jobId: b.projectId,
    }
  }
  const parsed = parseManagerSiteBookingDocument(id, data, { timeZone })
  if (!parsed.ok) return null
  const b = parsed.booking
  return {
    id,
    collection: 'managerSiteBookings',
    personId: b.userId,
    dayKey: dayKeyInZone(new Date(b.dateMs), timeZone),
    timeSlot: b.timeSlot,
    workStartTime: b.workStartTime ?? null,
    workEndTime: b.workEndTime ?? null,
    isBreakRemoved: b.isBreakRemoved,
    otMultiplierOverride: b.otMultiplierOverride ?? null,
    jobId: b.locationId ?? null,
  }
}

export class OvertimeApprovalRefused extends Error {
  readonly bookingIds: string[]
  constructor(message: string, bookingIds: string[]) {
    super(message)
    this.name = 'OvertimeApprovalRefused'
    this.bookingIds = bookingIds
  }
}

/** The same decision on every line, whatever order the database gives them back in. */
function sameDecisions(a: unknown, b: unknown): boolean {
  const inOrder = (decisions: unknown) =>
    JSON.stringify(Object.entries((decisions ?? {}) as Record<string, object>).map(([id, decision]) => [id, Object.entries(decision).sort()]).sort())
  return inOrder(a) === inOrder(b)
}

type OvertimeReturnSaved = {
  appliedBookingIds: string[]
  staleBookingIds: string[]
  deletedBookingIds: string[]
  droppedBookingIds: string[]
  message: string
  deleted: Array<{ collection: string; bookingId: string; data: Record<string, unknown> | null }>
  userId: string
  rangeStart: string | null
}

/**
 * Return overtime (line manager or admin; rulebook 1.33.0 `overtimeReturnWrites`): one transaction that re-reads the
 * request and every booking and writes everything together — booking changes, the deletes of all-overtime bookings an
 * approved red X removes (each with its tombstone carrying `overtimeRequestId`), one review per returned line, and the
 * request (`approved`, with `staleBookingIds` / `deletedBookingIds`). A line whose booking changed since it was sent goes
 * back to the person (skip-and-name). Then the person hears "Your line manager {name} has returned your overtime
 * request" (`overtimeReturnedMessage`).
 */
export async function returnOvertimeRequest(input: {
  organizationId: string
  requestId: string
  decisions: Record<string, OvertimeDecision>
  organization: OvertimeOrganization
  timeZone: string
  decider: User
  requester: User | null
  users: ReadonlyArray<User>
  /** Every id the requester goes by (users ids and their operatives rows). */
  requesterIds: ReadonlyArray<string>
}): Promise<{ appliedBookingIds: string[]; staleBookingIds: string[]; deletedBookingIds: string[]; droppedBookingIds: string[]; message: string }> {
  const orgId = input.organizationId
  // Bookings this decider cannot read (enforced reads) are left out, never read inside the transaction.
  const before = await getDoc(doc(db, 'organizations', orgId, 'overtimeRequests', input.requestId))
  const unreadable: string[] = []
  if (before.exists()) {
    const pre = parseOvertimeRequestDocument(before.id, before.data())
    for (const line of pre.lines) {
      try {
        await getDoc(doc(db, 'organizations', orgId, line.collection, line.bookingId))
      } catch (error) {
        if ((error as { code?: string })?.code === 'permission-denied') unreadable.push(line.bookingId)
        else throw error
      }
    }
  }
  // After a dropped answer the step runs again, over its own save: a request that stands as this press left it is saved.
  const own = { left: null as Record<string, unknown> | null, answer: null as OvertimeReturnSaved | null }
  const result = await runTransaction(db, async (tx): Promise<OvertimeReturnSaved> => {
    const requestRef = doc(db, 'organizations', orgId, 'overtimeRequests', input.requestId)
    const requestSnap = await tx.get(requestRef)
    if (!requestSnap.exists()) throw new OvertimeApprovalRefused('This request no longer exists.', [])
    const standing = requestSnap.data() as Record<string, unknown>
    const ours = own.left && standing.status === own.left.status && standing.decidedBy === own.left.decidedBy && sameDecisions(standing.decisions, own.left.decisions)
    if (ours && own.answer) return own.answer
    const request = parseOvertimeRequestDocument(requestSnap.id, requestSnap.data())
    const bookings: Record<string, OvertimeBookingInput | null> = {}
    const stored: Record<string, Record<string, unknown>> = {}
    for (const line of request.lines) {
      if (unreadable.includes(line.bookingId)) continue
      const snap = await tx.get(doc(db, 'organizations', orgId, line.collection, line.bookingId))
      if (snap.exists()) stored[line.bookingId] = snap.data() as Record<string, unknown>
      bookings[line.bookingId] = snap.exists()
        ? bookingInputFromDoc(line.collection, snap.id, snap.data() as Record<string, unknown>, input.timeZone)
        : null
    }
    const writes = overtimeReturnWrites({
      request,
      decisions: input.decisions,
      bookings,
      organization: input.organization,
      timeZone: input.timeZone,
      deciderId: input.decider.id,
      requesterIds: input.requesterIds,
      unreadableBookingIds: unreadable,
      platform: 'web',
    })
    if (!writes.ok) throw new OvertimeApprovalRefused(writes.message, writes.bookingIds)
    for (const write of writes.bookingWrites) {
      const update: Record<string, unknown> = { ...write.set, ...metadata() }
      for (const key of write.remove) update[key] = deleteField()
      tx.update(doc(db, 'organizations', orgId, write.collection, write.bookingId), update)
    }
    // Rulebook 1.33.0 item f: the booking and its tombstone (naming the request) in the same transaction.
    for (const del of writes.bookingDeletes) {
      tx.delete(doc(db, 'organizations', orgId, del.collection, del.bookingId))
      tx.set(doc(db, 'organizations', orgId, BOOKING_TOMBSTONE_COLLECTION, del.bookingId), { ...del.tombstone, deletedAt: serverTimestamp() })
    }
    for (const review of writes.reviewWrites) {
      tx.set(doc(db, 'organizations', orgId, 'overtimeReviews', review.docId), {
        ...review.fields,
        reviewedAt: serverTimestamp(),
        ...metadata(),
      })
    }
    tx.update(requestRef, { ...writes.requestFields, decidedAt: serverTimestamp(), ...metadata() })
    own.left = writes.requestFields as Record<string, unknown>
    own.answer = {
      appliedBookingIds: writes.appliedBookingIds,
      staleBookingIds: writes.staleBookingIds,
      deletedBookingIds: writes.deletedBookingIds,
      droppedBookingIds: writes.droppedBookingIds,
      message: writes.message,
      deleted: writes.bookingDeletes.map((del) => ({ collection: del.collection, bookingId: del.bookingId, data: stored[del.bookingId] ?? null })),
      userId: request.userId,
      rangeStart: request.rangeStart,
    }
    return own.answer
  })
  // Rulebook 1.138.0 §13: each booking the Return deleted was cancelled. The person hears it from the Return itself, so
  // they get no second notice.
  for (const row of result.deleted) {
    void notifyBookingDocumentCancelled(orgId, row.collection, row.bookingId, row.data, { alreadyNotifiedUserIds: [result.userId] }).catch(
      () => undefined
    )
  }
  const roster = rulebookRoster(input.users)
  const deciderPerson = rulebookPerson(input.decider, input.users)
  const requesterRow = input.users.find((row) => row.id === result.userId) || input.requester
  const notice = overtimeReturnedMessage({
    // As the iPhone and the request notice name a person: the name, else the email address.
    deciderName: noticePersonName(input.decider),
    deciderIsLineManager: requesterRow ? overtimeDeciderIsLineManager(deciderPerson, rulebookPerson(requesterRow, input.users), roster) : false,
  })
  const recipients = overtimeReturnedRecipients(result.userId, deciderPerson, roster)
  await Promise.all(
    recipients.map((userId) =>
      saveInboxNotification({
        organizationId: orgId,
        type: OVERTIME_REQUEST_REVIEWED_TYPE,
        title: notice.title,
        message: notice.message,
        userId,
        relatedId: input.requestId,
        dayKey: result.rangeStart || null,
      }).catch(() => undefined)
    )
  )
  return {
    appliedBookingIds: result.appliedBookingIds,
    staleBookingIds: result.staleBookingIds,
    deletedBookingIds: result.deletedBookingIds,
    droppedBookingIds: result.droppedBookingIds,
    message: result.message,
  }
}

/**
 * A direct tick, X or cog by a PAYE person with no line manager (or the Super Admin) who may edit the booking: the
 * booking change — 1.33.0 or its delete with the tombstone, for an X on an all-overtime day — and the line's review in
 * one transaction, never over a booking that changed meanwhile; when the booking changes, `booking_hours_changed_by_owner` to the job's managers and the person's line
 * managers (inbox only).
 */
export async function applyDirectOvertime(input: {
  organizationId: string
  booking: OvertimeBookingInput
  action: OvertimeDecision
  organization: OvertimeOrganization
  timeZone: string
  person: User
  users: ReadonlyArray<User>
  job: Project | null | undefined
}): Promise<boolean> {
  const writes = overtimeDirectWrites({
    booking: input.booking,
    action: input.action,
    userId: input.person.id,
    reviewerId: input.person.id,
    organization: input.organization,
    timeZone: input.timeZone,
    platform: 'web',
  })
  if (!writes) return false
  const { bookingId, collection: bookingCollection } = writes.reviewWrite.fields as { bookingId: string; collection: 'bookings' | 'managerSiteBookings' }
  const bookingRef = doc(db, 'organizations', input.organizationId, bookingCollection, bookingId)
  const reviewRef = doc(db, 'organizations', input.organizationId, 'overtimeReviews', writes.reviewWrite.docId)
  // As in a Return: the booking is read in the transaction that writes, and one that is no longer the booking shown
  // (`overtimeLineIsStale`) is left as it is. After a dropped answer the step runs again, over its own save: a booking
  // that is now as this press left it (or gone, when this press deletes it) is saved, and nobody else changed it.
  let before: Record<string, unknown> | null = null
  const stored = await runTransaction(db, async (tx) => {
    // The rules refuse somebody who may not see every booking a booking that is gone, or is theirs no more.
    const snap = await tx.get(bookingRef).catch((error) => {
      if ((error as { code?: string })?.code === 'permission-denied') return null
      throw error
    })
    const data = snap?.exists() ? (snap.data() as Record<string, unknown>) : null
    const live = data ? bookingInputFromDoc(bookingCollection, bookingId, data, input.timeZone) : null
    // Given to somebody else with the same hours, it is not the booking shown either.
    const theirs = live !== null && normalizeDocumentId(live.personId) !== normalizeDocumentId(input.booking.personId)
    if (theirs || overtimeLineIsStale(overtimeBookingFingerprint(input.booking), live)) {
      const written = !theirs && (writes.bookingDelete ? !data : !overtimeLineIsStale(writes.reviewWrite.fields.fingerprint as string, live))
      // This press's own save left its review as well; a change somebody else made did not.
      if (before && written) {
        const review = (await tx.get(reviewRef).catch(() => null))?.data()
        if (review?.fingerprint === writes.reviewWrite.fields.fingerprint && review?.decision === writes.reviewWrite.fields.decision) return before
      }
      throw new OvertimeApprovalRefused(OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE, [bookingId])
    }
    before = data
    if (writes.bookingDelete) {
      tx.delete(bookingRef)
      tx.set(doc(db, 'organizations', input.organizationId, BOOKING_TOMBSTONE_COLLECTION, writes.bookingDelete.bookingId), {
        ...writes.bookingDelete.tombstone,
        deletedAt: serverTimestamp(),
      })
    }
    if (writes.bookingWrite) {
      const update: Record<string, unknown> = { ...writes.bookingWrite.set, ...metadata() }
      for (const key of writes.bookingWrite.remove) update[key] = deleteField()
      tx.update(bookingRef, update)
    }
    tx.set(reviewRef, {
      ...writes.reviewWrite.fields,
      reviewedAt: serverTimestamp(),
      ...metadata(),
    })
    return before
  })
  if (writes.hoursChanged) {
    const recipients = bookingHoursChangedRecipients(
      rulebookPerson(input.person, input.users),
      input.job ? jobManagerIds(input.job as unknown as Record<string, unknown>) : [],
      rulebookRoster(input.users)
    )
    // Rulebook 1.138.0 §13: whoever booked it is told too, unless "Hours changed" below already tells them.
    if (writes.bookingDelete) {
      void notifyBookingDocumentCancelled(
        input.organizationId,
        writes.bookingDelete.collection,
        writes.bookingDelete.bookingId,
        // Rulebook 1.138.0: the booking as it was before the delete (who booked it).
        stored,
        { alreadyNotifiedUserIds: recipients }
      ).catch(() => undefined)
    }
    // Rulebook 1.139.0 (`bookingHoursChangedNotice`): the row's words, the same on every app.
    const notice = bookingHoursChangedNotice({ owner: input.person, booking: input.booking, removed: Boolean(writes.bookingDelete) })
    await Promise.all(
      recipients.map((userId) =>
        saveInboxNotification({
          organizationId: input.organizationId,
          ...notice,
          userId,
        }).catch(() => undefined)
      )
    )
  }
  return true
}

/** Generate overtime report: saves the snapshot (written once, `saveOwnReport`) and returns it with its id. */
export async function saveOvertimeReport(input: {
  organizationId: string
  person: User
  companyName: string
  rangeStart: string
  rangeEnd: string
  lines: ReadonlyArray<OvertimeLine>
}): Promise<OvertimeReportSnapshot & { id: string }> {
  const snapshot = overtimeReportSnapshot({
    userId: input.person.id,
    userName: personSignatureName(input.person),
    companyName: input.companyName,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
    lines: input.lines,
    generatedBy: input.person.id,
  })
  const id = await saveOwnReport({
    organizationId: input.organizationId,
    collectionName: 'overtimeReports',
    snapshot,
    extra: { generatedAt: serverTimestamp(), ...metadata() },
  })
  return { ...snapshot, id }
}

/**
 * Live bookings of one person for the Overtime screens: labour bookings under each of their ids (`operativeId ==`,
 * one query per id, as the read rules require) and their manager site bookings (`userId ==`). Mapped through the
 * rulebook readers; job number and name from `jobs`. `isOperative`: the manager site bookings are from when they were a
 * manager, and the security rules may refuse them (before 1.183.0 is published): a refused read counts as none.
 * `onReads` (1.194.2): how far the bookings and the manager site bookings have come, each over all of their ids.
 */
export function listenPersonOvertimeBookings(input: {
  organizationId: string
  operativeIds: ReadonlyArray<string>
  userIds: ReadonlyArray<string>
  isOperative?: boolean
  timeZone: string
  jobs: ReadonlyArray<Project>
  onChange: (rows: OvertimeBookingInput[]) => void
  onError?: (error: Error) => void
  onReads?: (reads: Pick<OvertimeReportReads, 'bookings' | 'managerSiteBookings'>) => void
}): Unsubscribe {
  const job = jobLookup(input.jobs, [])
  const parts = new Map<string, OvertimeBookingInput[]>()
  const labourIds = Array.from(new Set(input.operativeIds.filter(Boolean)))
  const managerIds = Array.from(new Set(input.userIds.filter(Boolean)))
  const states = {
    bookings: new Map<string, OvertimeReadState>(labourIds.map((id) => [id, 'reading'])),
    managerSiteBookings: new Map<string, OvertimeReadState>(managerIds.map((id) => [id, 'reading'])),
  }
  const together = (list: Map<string, OvertimeReadState>): OvertimeReadState => {
    const all = [...list.values()]
    return all.includes('failed') ? 'failed' : all.includes('reading') ? 'reading' : 'read'
  }
  const emit = () => {
    const seen = new Set<string>()
    const out: OvertimeBookingInput[] = []
    for (const rows of parts.values()) {
      for (const row of rows) {
        const key = `${row.collection}/${row.id}`
        if (seen.has(key)) continue
        seen.add(key)
        const found = job(row.jobId)
        out.push({ ...row, jobNumber: found?.jobNumber ?? row.jobNumber ?? '', jobName: found?.siteName ?? row.jobName ?? '' })
      }
    }
    input.onChange(out)
  }
  const unsubs: Unsubscribe[] = []
  const listen = (collectionName: 'bookings' | 'managerSiteBookings', field: string, value: string) => {
    const key = `${collectionName}:${value}`
    let offCalendar = false
    const say = (state: OvertimeReadState) => {
      states[collectionName].set(value, offCalendar ? 'failed' : state)
      input.onReads?.({ bookings: together(states.bookings), managerSiteBookings: together(states.managerSiteBookings) })
    }
    unsubs.push(
      listenRows(
        query(collection(db, 'organizations', input.organizationId, collectionName), where(field, '==', value)),
        (rows) => {
          // The screen adds these up and reports them: one whose day is on no calendar is said, never left out.
          offCalendar = rows.some((row) => recordDatesOffCalendar(collectionName, row.data()))
          if (offCalendar) {
            say('failed')
            return input.onError?.(new Error(STORED_DATE_UNREAD_MESSAGE))
          }
          parts.set(
            key,
            rows
              .map((row) => bookingInputFromDoc(collectionName, row.id, row.data() as Record<string, unknown>, input.timeZone))
              .filter((row): row is OvertimeBookingInput => row != null)
          )
          emit()
        },
        (state) => {
          if (state === 'read') say('read')
        },
        (error) => {
          const refused = (error as { code?: string }).code === 'permission-denied'
          if (!(input.isOperative && collectionName === 'managerSiteBookings' && refused)) {
            say('failed')
            return input.onError?.(error)
          }
          parts.set(key, [])
          emit()
          say('read')
        }
      )
    )
  }
  for (const id of labourIds) listen('bookings', 'operativeId', id)
  for (const id of managerIds) listen('managerSiteBookings', 'userId', id)
  return () => unsubs.forEach((stop) => stop())
}
