/**
 * Web side of Replace (rulebook 1.41.0 §5, `bookingReplaceWrites`): a booking create or edit and, in the SAME
 * Firestore transaction, the delete of every booking it replaces with its tombstone. The rulebook gives the paths and
 * tombstones; this file only writes them. Review 1.41:
 *   - #3 the transaction reads the booking being saved and each replaced booking, with their tombstones, and the rulebook
 *     says whether the Replace goes on (`onlineReplaceDecision`: gone, changed since it was shown, or already saved by an
 *     earlier run whose answer was lost); a ref with no shown fingerprint refuses with
 *     `BOOKING_REPLACE_NOT_SHOWN_MESSAGE`; a server refusal and a dropped signal read `onlineReplaceFailureMessage`.
 *   - #2 a replaced booking on a signed or exported timesheet asks first (`bookingDeleteSignedTimesheetWarning`).
 *   - rulebook 1.138.0: each replaced booking was cancelled, so its booker and job managers are told.
 *   - #1 each replaced booking sends the PAYE overtime reopen notice, as a normal delete does.
 */

import {
  doc,
  runTransaction,
  serverTimestamp,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase/firestore'
import { auth } from '@/lib/firebase/config'
import { createWritePayload, MissingDocumentError } from '@/lib/firebase/partialWrite'
import type { SeenBookingReplaceRef } from '@/lib/bookings/bookingReplaceSeen'
import {
  BOOKING_REPLACE_NOT_SAVED_MESSAGE,
  BOOKING_REPLACE_NOT_SHOWN_MESSAGE,
  bookingReplaceWrites,
  bookingTombstonePath,
  offlineReplaceRefusalDecision,
  onlineReplaceDecision,
  onlineReplaceFailureMessage,
  type BookingReplaceRef,
  type BookingReplaceWritePlan,
  type OnlineReplaceTarget,
} from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export const BOOKING_REPLACE_CANCELLED_MESSAGE = 'Not replaced — nothing was saved.'

export class BookingReplaceError extends Error {}

function signedInUserId(): string {
  const uid = auth?.currentUser?.uid
  if (!uid) throw new BookingReplaceError('Sign in again to replace this booking.')
  return uid
}

/** A replaced booking as this screen holds it (its stored shape), for the re-check, the warning and the notice. */
type ReplacedCopy = {
  ref: BookingReplaceRef
  personId: string | null
  dayKey: string | null
  notify: (() => void) | null
}

async function replacedCopies(organizationId: string, refs: ReadonlyArray<BookingReplaceRef>): Promise<ReplacedCopy[]> {
  const [labourStore, managerStore, { dayKey }, { notifyBookingCancelled }] = await Promise.all([
    import('@/lib/stores/bookingStore'),
    import('@/lib/stores/managerScheduleStore'),
    import('@/lib/ios-parity/londonTime'),
    import('@/lib/notifications/bookingCancelledNotices'),
  ])
  const zone = organizationZoneOr()
  return refs.map((ref): ReplacedCopy => {
    const id = ref.bookingId.toLowerCase()
    if (ref.collection === 'bookings') {
      const row = labourStore.useBookingStore.getState().bookings.find((b) => String(b.id).toLowerCase() === id)
      return {
        ref,
        personId: row ? String(row.operativeId || '') || null : null,
        dayKey: row ? dayKey(new Date(row.date), zone) : null,
        notify: row
          ? () => {
              labourStore.notifyOvertimeReopenedSoon(row, null)
              void notifyBookingCancelled(organizationId, { collection: 'bookings', booking: row }).catch(() => undefined)
            }
          : null,
      }
    }
    const row = managerStore.useManagerScheduleStore.getState().managerSiteBookings.find((b) => String(b.id).toLowerCase() === id)
    return {
      ref,
      personId: row ? row.userId : null,
      dayKey: row ? dayKey(new Date(row.date), zone) : null,
      notify: row
        ? () => {
            managerStore.notifyOvertimeReopenedSoon(organizationId, row, null)
            void notifyBookingCancelled(organizationId, { collection: 'managerSiteBookings', booking: row }).catch(() => undefined)
          }
        : null,
    }
  })
}

/**
 * Rulebook 1.33.0 `bookingDeleteSignedTimesheetWarning` for the replaced bookings, on exactly the inputs the delete
 * notice uses (platform guardrail 1): every id the booked person goes by (`bookedPersonTimesheetUserIds`) and their
 * `settings/timesheet_*` documents, sheets stored without `userId` included (`personTimesheetDocs`). A sheet this
 * viewer cannot read gives no warning. The text, or null.
 */
async function signedTimesheetWarning(db: Firestore, organizationId: string, copies: ReadonlyArray<ReplacedCopy>): Promise<string | null> {
  const [{ useOrgUserStore }, { useOperativeStore }, { personTimesheetDocs }, { signedTimesheetWarningForBookings }] = await Promise.all([
    import('@/lib/stores/siteAuditStore'),
    import('@/lib/stores/operativeStore'),
    import('@/lib/bookings/signedTimesheetDeleteNotice'),
    import('@/lib/bookings/signedTimesheetDeleteWarning'),
  ])
  const { users, userIdAliases } = useOrgUserStore.getState()
  return signedTimesheetWarningForBookings({
    bookings: copies,
    users,
    operatives: useOperativeStore.getState().operatives,
    userIdAliases,
    timeZone: organizationZoneOr(),
    loadDocs: (userIds) => personTimesheetDocs(organizationId, userIds, db),
  })
}

function errorCode(error: unknown): string {
  return String((error as { code?: unknown } | null)?.code ?? '').replace(/^firestore\//, '')
}

/** A server time read back from a document, as text (`onlineReplaceDecision` compares two for one commit). */
function serverTimeText(value: unknown): string {
  const time = value as { seconds?: unknown; nanoseconds?: unknown } | null | undefined
  return typeof time?.seconds === 'number' ? `${time.seconds}.${Number(time.nanoseconds ?? 0)}` : ''
}

/** The booking's own write on the transaction. `false`: an edit that changed no field, so nothing was written on it. */
type BookingWrite = (tx: Transaction, ref: DocumentReference) => void | boolean | Promise<void | boolean>

/** The job (or other place) and person of the booking being saved. */
export type BookingReplaceTargetPlace = {
  projectId?: string | null
  userId?: string | null
  locationType?: string | null
  locationId?: string | null
}

/** `canWriteBooking` for the booking being saved, with the jobs and managers as this browser holds them now. */
async function mayStillWrite(
  collection: BookingReplaceRef['collection'],
  target: BookingReplaceTargetPlace
): Promise<{ mayWrite: boolean; changesBookings: boolean } | null> {
  const [{ useAuthStore }, { useProjectStore }, { useOperativeStore }, { userCanWriteBooking }, { staffAccountRole }] = await Promise.all([
    import('@/lib/stores/authStore'),
    import('@/lib/stores/projectStore'),
    import('@/lib/stores/operativeStore'),
    import('@/lib/access/bookingAccess'),
    import('@/lib/permissions'),
  ])
  const user = useAuthStore.getState().user
  if (!user) return null
  const { projects, smallWorks } = useProjectStore.getState()
  const jobId = String((collection === 'managerSiteBookings' ? target.locationId : target.projectId) ?? '').toLowerCase()
  const job = jobId ? [...projects, ...smallWorks].find((row) => String(row.id).toLowerCase() === jobId) : undefined
  const role = staffAccountRole(user)
  return {
    mayWrite: userCanWriteBooking(user, { collection, ...target }, job, useOperativeStore.getState().managers),
    changesBookings: Boolean(role && !role.isOperativeMode && (role.isManager || role.isAdmin || role.isSuperAdmin)),
  }
}

/**
 * What a Replace that was not saved says (`onlineReplaceFailureMessage`). `rights` is asked only when the server refused the
 * write; when that cannot be answered (a part of the page that no longer loads) the plain refusal is said, never its error.
 */
export async function replaceNotSavedMessage(
  code: string,
  rights: () => Promise<{ mayWrite: boolean; changesBookings: boolean } | null>
): Promise<string> {
  const may = code === 'permission-denied' ? await rights().catch(() => null) : null
  return onlineReplaceFailureMessage({ code, ...may })
}

/** Leaves the transaction with nothing written: an earlier run of this save went through and its answer was lost. */
class ReplaceAlreadySaved extends Error {}

/**
 * The checked transaction of a Replace. It reads everything `onlineReplaceDecision` needs, and writes only on its `apply`
 * (the booking, each replaced booking's delete and its tombstone). Returns when the Replace is saved, by this run or by an
 * earlier one whose answer was lost; throws `BookingReplaceError` with the rulebook's words, or `MissingDocumentError` for
 * an edit of a booking deleted on another device (rulebook §1: refused, never re-created). A write the server refuses is
 * read and decided once more (`offlineReplaceRefusalDecision`): the rules also refuse when somebody else has just removed a
 * replaced booking, and that is "already removed", not a permission the person lost.
 */
export async function runBookingReplaceTransaction(
  db: Firestore,
  input: {
    organizationId: string
    booking: { collection: 'bookings' | 'managerSiteBookings'; bookingId: string }
    plan: BookingReplaceWritePlan
    /** The fingerprint each of `plan.deletes` had when the person was shown it, same order. */
    shown: ReadonlyArray<string>
    write: BookingWrite
    existing?: boolean
    userId: string
    timeZone: string
  }
): Promise<void> {
  const { plan } = input
  const ref = doc(db, plan.bookingPath)
  const tombstonePath = bookingTombstonePath(input.organizationId, input.booking.bookingId)
  if (!tombstonePath) throw new BookingReplaceError(BOOKING_REPLACE_NOT_SAVED_MESSAGE)
  let sentBefore = false
  let changesNothing = false
  const run = () =>
    runTransaction(db, async (tx) => {
      const stored = await tx.get(ref)
      const tombstoned = input.existing ? false : (await tx.get(doc(db, tombstonePath))).exists()
      const replaced: OnlineReplaceTarget[] = []
      for (const [index, row] of plan.deletes.entries()) {
        const live = await tx.get(doc(db, row.path))
        const tombstone = await tx.get(doc(db, row.tombstonePath))
        replaced.push({
          collection: row.collection,
          bookingId: row.bookingId,
          fingerprint: input.shown[index],
          live: live.exists() ? createWritePayload(live.data()) : null,
          tombstoned: tombstone.exists(),
          deletedBy: String(tombstone.data()?.deletedBy ?? ''),
          deletedAt: serverTimeText(tombstone.data()?.deletedAt),
        })
      }
      const answer = onlineReplaceDecision({
        booking: {
          ...input.booking,
          exists: stored.exists(),
          tombstoned,
          edit: input.existing ? { sentBefore, savedBy: input.userId, savedAt: serverTimeText(stored.data()?.updatedAt), changesNothing } : null,
        },
        replaced,
        timeZone: input.timeZone,
      })
      if (answer.decision === 'alreadySaved') throw new ReplaceAlreadySaved()
      if (answer.decision === 'refuseBookingGone') throw new MissingDocumentError(ref.path)
      if (answer.decision !== 'apply') throw new BookingReplaceError(answer.message ?? BOOKING_REPLACE_NOT_SAVED_MESSAGE)
      changesNothing = (await input.write(tx, ref)) === false
      for (const row of plan.deletes) {
        tx.delete(doc(db, row.path))
        tx.set(doc(db, row.tombstonePath), { ...row.tombstone, deletedAt: serverTimestamp() })
      }
      sentBefore = true
    })
  try {
    await run().catch((error: unknown) => {
      // The rulebook's own refusals are final; only the server's is read again.
      if (error instanceof MissingDocumentError || offlineReplaceRefusalDecision(errorCode(error)) === 'retry') throw error
      return run()
    })
  } catch (error) {
    if (!(error instanceof ReplaceAlreadySaved)) throw error
  }
}

/**
 * The booking write (`write`: a create or a partial edit on the transaction) and, for each replaced booking, its
 * delete and tombstone — every replaced booking re-read first, all in one transaction. `existing` (an edit): the
 * booking being saved must still exist (`MissingDocumentError` otherwise, as a normal edit). Throws
 * `BookingReplaceError` with a plain message when nothing was written. Returns the replaced refs.
 */
export async function commitBookingReplace(
  db: Firestore,
  input: {
    organizationId: string
    booking: { collection: 'bookings' | 'managerSiteBookings'; bookingId: string }
    /** Re-review 1.41 #3: each with the fingerprint of the booking as the person was shown it (`stampShownReplaceRefs`). */
    replaced: ReadonlyArray<SeenBookingReplaceRef>
    write: BookingWrite
    existing?: boolean
    /** Where the booking being saved is, so a refusal can say the person no longer manages that job. */
    target?: BookingReplaceTargetPlace
  }
): Promise<BookingReplaceRef[]> {
  const userId = signedInUserId()
  const plan = bookingReplaceWrites({
    organizationId: input.organizationId,
    booking: input.booking,
    replaced: input.replaced,
    deletedBy: userId,
    deletedFrom: 'web',
  })
  if (!plan) throw new BookingReplaceError(BOOKING_REPLACE_NOT_SAVED_MESSAGE)
  // The fingerprint each replaced booking had when the person was shown it; none (not on this screen) refuses, fail closed.
  const shown = new Map(input.replaced.map((ref) => [`${ref.collection}/${ref.bookingId.toLowerCase()}`, ref.fingerprint ?? '']))
  const expected = plan.deletes.map((row) => shown.get(`${row.collection}/${row.bookingId.toLowerCase()}`) ?? '')
  if (expected.some((fingerprint) => !fingerprint)) throw new BookingReplaceError(BOOKING_REPLACE_NOT_SHOWN_MESSAGE)
  const copies = await replacedCopies(
    input.organizationId,
    plan.deletes.map((d) => ({ collection: d.collection, bookingId: d.bookingId }))
  )
  const warning = await signedTimesheetWarning(db, input.organizationId, copies)
  if (warning && typeof window !== 'undefined' && !window.confirm(`${warning}\n\nReplace the booking anyway?`)) {
    throw new BookingReplaceError(BOOKING_REPLACE_CANCELLED_MESSAGE)
  }
  try {
    await runBookingReplaceTransaction(db, {
      organizationId: input.organizationId,
      booking: input.booking,
      plan,
      shown: expected,
      write: input.write,
      existing: input.existing,
      userId,
      timeZone: organizationZoneOr(),
    })
  } catch (error) {
    if (error instanceof BookingReplaceError || error instanceof MissingDocumentError) throw error
    // The words are the rulebook's (`onlineReplaceFailureMessage`), never the server's technical text.
    const code = errorCode(error)
    const { target } = input
    console.warn('Replace not saved', code || error)
    throw new BookingReplaceError(
      await replaceNotSavedMessage(code, async () => (target ? mayStillWrite(input.booking.collection, target) : null))
    )
  }
  // Rulebook 1.33.0 §25 reopen: each replaced booking's PAYE overtime line, as after a normal delete.
  for (const copy of copies) copy.notify?.()
  return plan.deletes.map((row) => ({ collection: row.collection, bookingId: row.bookingId }))
}

/** Drops replaced bookings from both booking stores at once (the live listeners confirm it). */
export async function forgetReplacedBookings(organizationId: string, removed: ReadonlyArray<BookingReplaceRef>): Promise<void> {
  if (removed.length === 0) return
  const [{ useBookingStore }, { useManagerScheduleStore }, { forgetOrgPlanDoc }, { forgetOrgCollectionDoc }] = await Promise.all([
    import('@/lib/stores/bookingStore'),
    import('@/lib/stores/managerScheduleStore'),
    import('@/lib/firebase/subscribeOrgPlan'),
    import('@/lib/firebase/subscribeOrgCollection'),
  ])
  const gone = (name: string) => new Set(removed.filter((r) => r.collection === name).map((r) => r.bookingId.toLowerCase()))
  const labour = gone('bookings')
  const manager = gone('managerSiteBookings')
  for (const row of removed) {
    forgetOrgPlanDoc(row.collection, organizationId, row.bookingId)
    forgetOrgCollectionDoc(row.collection, organizationId, row.bookingId)
  }
  if (labour.size > 0) {
    useBookingStore.setState({ bookings: useBookingStore.getState().bookings.filter((b) => !labour.has(String(b.id).toLowerCase())) })
  }
  if (manager.size > 0) {
    useManagerScheduleStore.setState({
      managerSiteBookings: useManagerScheduleStore.getState().managerSiteBookings.filter((b) => !manager.has(String(b.id).toLowerCase())),
    })
  }
}
