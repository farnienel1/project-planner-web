'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { bookingCoverageAfterPublish, bookingCoverageOnSubscribe, rowsAnswered, type BookingCoverage } from '@/lib/firebase/orgCollectionMerge'
import { create } from 'zustand'
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore'
import { addBookingDeleteWithTombstone, commitBookingMove, deleteBookingWithTombstone } from '@/lib/bookings/bookingTombstoneWrite'
import { BOOKING_TOMBSTONE_COLLECTION } from '@/lib/canonical'
import { auth, db } from '@/lib/firebase/config'
import { MissingDocumentError, addPartialDocumentToBatch, createWritePayload, savePartialDocument } from '@/lib/firebase/partialWrite'
import { BOOKING_SLOT_WRITE_GROUP, bookingUpdateWriteFields } from '@/lib/canonical/workDocumentReaders'
import { BOOKING_REPLAY_REFUSED_MESSAGE } from '@/lib/canonical/bookingTombstones'
import type { BookingReplaceRef } from '@/lib/canonical/bookingReplace'
import { commitBookingReplace, forgetReplacedBookings } from '@/lib/bookings/bookingReplaceWrite'

/** Rulebook 1.41.0 §5: the bookings this save replaces (deleted with their tombstones in the same batch). */
export type BookingReplaceOptions = { replaces?: ReadonlyArray<BookingReplaceRef> | null }
import { forgetOrgCollectionDoc, hasOrgCollectionSnapshot, isOrgCollectionSubscribed, subscribeOrgCollection, unsubscribeOrgCollection, type OrgCollectionDoc, type OrgCollectionSnapshotMeta } from '@/lib/firebase/subscribeOrgCollection'
import { forgetOrgPlanDoc, subscribeOrgPlan, unsubscribeOrgPlan } from '@/lib/firebase/subscribeOrgPlan'
import { bookingPlanInputs, bookingPlanParts, webJobAccessViewer } from '@/lib/access/readPlan'
import { securitySwitchesReady } from '@/lib/access/securitySwitches'
import { useAuthStore } from '@/lib/stores/authStore'
import { captureOrganizationContext, organizationContextStillCurrent, recordDatesOffCalendar, writeMetadataFields } from '@/lib/canonical'
import { organizationIdsMatch } from '@/lib/orgMembership/webActiveOrg'
import { bookingsFromListenerDocs } from '@/lib/stores/bookingListMerge'
import { newUppercaseUuid } from '@/lib/ios-parity/uuid'
import { londonMidnight } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { serializeBooking } from '@/lib/ios-parity/converters'
import { resolveBookingJobCollection } from '@/lib/bookings/jobCollection'
import { bookingOperativeIdForEdit, bookingOperativeIdForWrite } from '@/lib/bookings/bookingPersonWrite'
import { announceSignedTimesheetDelete, announceSignedTimesheetMove } from '@/lib/bookings/signedTimesheetDeleteNotice'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking } from '@/types'
import {
  bookingDownloadConstraints,
  bookingDownloadQueryId,
  launchBookingNeededDayKeys,
  nextBookingDownload,
  type BookingDownload,
  type BookingDownloadRequest,
} from '@/lib/firebase/bookingDownloadBound'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'

/** Current listener bound per organisation. A new organisation starts again from the launch bound. */
let bookingDownloadOrgId = ''
let bookingDownload: BookingDownload = { loadedFromDayKey: null, fullHistory: false }

/**
 * Rulebook 1.10.0 §17: a viewer who may not read every booking runs `bookingQueryPlan` — one query per visible job
 * (every spelling of its id) and their own bookings, each with the download bound; everyone else keeps the
 * whole-collection listener.
 */
function subscribeBookingsFor(
  key: string,
  organizationId: string,
  collectionName: 'bookings',
  onDocs: (docs: OrgCollectionDoc[], meta?: OrgCollectionSnapshotMeta) => void,
  onError: (error: { message: string }) => void,
  options: { queryId: string; constraints: ReturnType<typeof bookingDownloadConstraints> }
): void {
  const inputs = bookingPlanInputs()
  const parts = bookingPlanParts(
    webJobAccessViewer(useAuthStore.getState().user),
    collectionName,
    inputs.visibleJobIds,
    inputs.ownBookingIds,
    options.constraints,
    options.queryId,
    null,
    inputs.formerLoginIds
  )
  if (parts === null) {
    unsubscribeOrgPlan(key)
    subscribeOrgCollection(key, organizationId, collectionName, onDocs, onError, options)
    return
  }
  unsubscribeOrgCollection(key)
  void subscribeOrgPlan(key, organizationId, collectionName, parts, onDocs, onError)
}

function organizationDataFor(organizationId: string): Record<string, unknown> | null {
  const state = useOrganizationDocumentStore.getState()
  return state.organizationId === organizationId ? ((state.data as Record<string, unknown> | null) ?? null) : null
}

export type LoadBookingsOptions = BookingDownloadRequest & { force?: boolean }

interface BookingState {
  bookings: Booking[]
  loading: boolean
  ready: boolean
  error: string | null
  /**
   * Rulebook 1.43.0 (`timesheetSnapshotReady`): what the last snapshot delivered covers — the organisation and whether
   * it is the whole archive — so a timesheet is never signed before its period's bookings have arrived. `loading`
   * alone is not enough: widening an open listener to the full archive keeps the rows already shown.
   */
  coverage: BookingCoverage | null
  /**
   * Live bookings for the organisation. Without options the listener starts at canonical
   * `bookingLoadStart` (this week's Monday or the warning window start, whichever is earlier).
   * `fromDayKey` moves the start earlier for a screen showing older days; `fullHistory` loads
   * the whole archive (weekly report, timesheets history, job totals). The bound never moves later.
   */
  loadBookings: (organizationId: string, options?: LoadBookingsOptions) => Promise<void>
  /**
   * Rulebook 1.20.2: a create always gets a fresh document id and a plain create write — never a caller-chosen id or a
   * merge, so a new booking can never land on (and overwrite fields of) an existing booking.
   */
  createBooking: (booking: Omit<Booking, 'id' | 'createdAt' | 'updatedAt'>, options?: BookingReplaceOptions) => Promise<void>
  /**
   * Owner answer 11 Nov (item 4): a manager site booking moved onto a job as a labour booking — the new labour booking
   * and the delete of the manager site booking with its tombstone in ONE batch, so a failure leaves both as they were.
   */
  moveManagerSiteBookingIntoBookings: (
    booking: Omit<Booking, 'id' | 'createdAt' | 'updatedAt'>,
    fromManagerSiteBookingId: string
  ) => Promise<void>
  updateBooking: (id: string, updates: Partial<Booking>, options?: BookingReplaceOptions) => Promise<void>
  deleteBooking: (id: string, organizationId: string) => Promise<void>
}

function requireDb() {
  if (!db) throw new Error('Firebase is not configured')
  return db
}

export const useBookingStore = create<BookingState>((set, get) => ({
  bookings: [],
  loading: false,
  ready: false,
  error: null,
  coverage: null,

  loadBookings: async (organizationId: string, options?: LoadBookingsOptions) => {
    if (!organizationId || !db) return
    // Another company's answer says nothing about this one.
    if (bookingDownloadOrgId !== organizationId && get().bookings.length === 0) set({ ready: false })
    // Before the wait below: until the first answer an empty list is "loading", never "none".
    if (get().bookings.length === 0 && !get().ready) set({ loading: true })
    // Rulebook 1.26.0: plan for the `enforcedReads` switch as the rules read it now (first read of platformConfig/app).
    await securitySwitchesReady()
    void import('@/lib/access/readPlanSync').then((sync) => sync.followSecuritySwitches()).catch(() => undefined)
    if (bookingDownloadOrgId !== organizationId) {
      bookingDownloadOrgId = organizationId
      bookingDownload = { loadedFromDayKey: null, fullHistory: false }
    }
    const next = nextBookingDownload(
      bookingDownload,
      launchBookingNeededDayKeys(new Date(), organizationDataFor(organizationId)),
      options
    )
    bookingDownload = { loadedFromDayKey: next.loadedFromDayKey, fullHistory: next.fullHistory }
    const queryId = bookingDownloadQueryId(bookingDownload)
    const current = get().bookings
    const foreign =
      current.length > 0 &&
      current.every((row) => row.organizationId && !organizationIdsMatch(row.organizationId, organizationId))
    const already = isOrgCollectionSubscribed('bookings', organizationId, queryId)
    if (foreign) set({ bookings: [], loading: true, ready: false, error: null, coverage: null })
    else if (hasOrgCollectionSnapshot('bookings', organizationId, queryId) || current.length > 0) set({ loading: false })
    else set({ loading: true, error: null })
    // Review r318: a new query (a wider bound, a re-plan) starts with no coverage until it answers.
    set({ coverage: bookingCoverageOnSubscribe(get().coverage, already) })
    const coverage = { organizationId, fullHistory: bookingDownload.fullHistory, fromDayKey: bookingDownload.loadedFromDayKey }
    subscribeBookingsFor('bookings', organizationId, 'bookings', (docs, meta) => {
      const previous = get().bookings.filter(
        (row) => !row.organizationId || organizationIdsMatch(row.organizationId, organizationId)
      )
      const bookings = bookingsFromListenerDocs({ organizationId, docs, previous })
      // 1.43.0: `coverage` only from a server answer of this query (every part of a plan): cached or partial rows
      // (a widened bound replays the narrower rows first) never count as the period's bookings.
      const answered = rowsAnswered(bookings, meta)
      set({ bookings, loading: !answered, ready: answered, coverage: bookingCoverageAfterPublish(coverage, meta, docs.some((entry) => recordDatesOffCalendar('bookings', entry.data))) })
    }, (error) => {
      set({ error: plainErrorMessage(error, 'Failed to load bookings'), loading: false })
    }, { queryId, constraints: bookingDownloadConstraints(bookingDownload) })
  },

  createBooking: async (bookingData, options) => {
    const firestore = requireDb()
    const organizationId = bookingData.organizationId?.trim() || ''
    if (!organizationId) throw new Error('Missing organisation for booking')
    // Rulebook 1.101.0 (`bookingPersonIdForWrite`): filed under the person's login account when the chosen id is their
    // Operatives row; a ghost or list-only person keeps their id.
    const operativeId = await bookingOperativeIdForWrite(organizationId, bookingData.operativeId)
    // Rulebook 1.138.0: who booked it, by account (`bookedByUserId`), beside the `bookedBy` name.
    const booking = await newBookingRecord({ ...bookingData, operativeId, bookedByUserId: auth?.currentUser?.uid || undefined }, organizationId)
    const id = booking.id
    const payload = serializeBooking(booking)
    const captured = captureOrganizationContext()
    // Rulebook §1 / 1.9.0: a create carries write metadata (`writeMetadataFields`).
    const createFields = { ...createWritePayload(payload), ...(writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}) }
    const replaces = options?.replaces ?? []
    if (replaces.length > 0) {
      // Rulebook 1.41.0 §5 (`bookingReplaceWrites`): the create and each replaced delete + tombstone in one checked transaction.
      const removed = await commitBookingReplace(firestore, {
        organizationId,
        booking: { collection: 'bookings', bookingId: id },
        replaced: replaces,
        target: { projectId: booking.projectId },
        write: (tx, ref) => {
          tx.set(ref, createFields)
        },
      })
      await forgetReplacedBookings(organizationId, removed)
    } else {
      await setDoc(doc(firestore, 'organizations', organizationId, 'bookings', id), createFields)
    }
    if (!organizationContextStillCurrent(organizationId, captured)) return
    const { bookings } = get()
    if (!bookings.some((row) => row.id === id)) {
      set({ bookings: [...bookings, booking] })
    }
    // Rulebook 1.10.0 §13: the booked person gets `booking_created` (never the booker).
    notifyBookingCreatedSoon(booking)
  },

  moveManagerSiteBookingIntoBookings: async (bookingData, fromManagerSiteBookingId) => {
    const firestore = requireDb()
    const organizationId = bookingData.organizationId?.trim() || ''
    if (!organizationId) throw new Error('Missing organisation for booking')
    const deletedBy = auth?.currentUser?.uid
    if (!deletedBy) throw new Error('Sign in again to move this booking.')
    const captured = captureOrganizationContext()
    const operativeId = await bookingOperativeIdForWrite(organizationId, bookingData.operativeId)
    // Rulebook 1.138.0: a move is not a new booking — whoever booked the original still booked it.
    const { useManagerScheduleStore: sourceStore } = await import('@/lib/stores/managerScheduleStore')
    const bookedByUserId = sourceStore.getState().managerSiteBookings.find((row) => row.id === fromManagerSiteBookingId)?.bookedByUserId
    const booking = await newBookingRecord({ ...bookingData, operativeId, bookedByUserId }, organizationId)
    const id = booking.id
    // The same create payload as `createBooking` (write metadata, a plain create of a fresh id), plus the delete and
    // its tombstone (`bookingTombstoneWriteFields`) in the same batch.
    const batch = writeBatch(firestore)
    batch.set(doc(firestore, 'organizations', organizationId, 'bookings', id), {
      ...createWritePayload(serializeBooking(booking)),
      ...(writeMetadataFields(deletedBy, 'web') ?? {}),
    })
    addBookingDeleteWithTombstone(firestore, batch, {
      organizationId,
      collection: 'managerSiteBookings',
      bookingId: fromManagerSiteBookingId,
      deletedBy,
    })
    // Review (11 Nov): a source deleted on another device writes nothing and reads "This was deleted on another device."
    await commitBookingMove({
      sourceExists: async () => (await getDoc(doc(firestore, 'organizations', organizationId, 'managerSiteBookings', fromManagerSiteBookingId))).exists(),
      tombstoneExists: async () => (await getDoc(doc(firestore, 'organizations', organizationId, BOOKING_TOMBSTONE_COLLECTION, fromManagerSiteBookingId))).exists(),
      commit: () => batch.commit(),
      missing: () => new MissingDocumentError(`organizations/${organizationId}/managerSiteBookings/${fromManagerSiteBookingId}`),
    })
    // The organisation was switched while the move was written: the write stands, this screen's lists are not touched.
    if (!organizationContextStillCurrent(organizationId, captured)) return
    // A move tells nobody "You've Been Booked": the person was booked already (as the move the other way, and the phones).
    if (!get().bookings.some((row) => row.id === id)) set({ bookings: [...get().bookings, booking] })
    const { notifyManagerSiteBookingRemovedSoon, useManagerScheduleStore } = await import('@/lib/stores/managerScheduleStore')
    // Rulebook 1.33.0 §2: the move deleted the person's manager schedule booking — warn when its day (and, when the move
    // changed the day, the new day too; review of #363) is on a signed or exported timesheet of theirs. The same notice
    // as Delete; the move has gone ahead.
    const moved = useManagerScheduleStore.getState().managerSiteBookings.find((row) => row.id === fromManagerSiteBookingId)
    announceSignedTimesheetMove({
      organizationId,
      before: moved ? { personId: moved.userId, date: moved.date } : null,
      after: { personId: booking.operativeId, date: booking.date },
    })
    notifyManagerSiteBookingRemovedSoon(organizationId, fromManagerSiteBookingId)
  },

  updateBooking: async (id, updates, options) => {
    const firestore = requireDb()
    const { bookings } = get()
    const booking = bookings.find((row) => row.id === id)
    if (!booking) return
    const organizationId = booking.organizationId || ''
    if (!organizationId) throw new Error('Missing organisation for booking')
    const nextJobId = updates.projectId ?? booking.projectId
    const jobChanged = String(nextJobId).toLowerCase() !== String(booking.projectId).toLowerCase()
    // Rulebook 1.11.0: an edit writes the job's collection too (adds it to a booking saved before 1.11.0).
    const jobCollection =
      (jobChanged ? updates.jobCollection : updates.jobCollection ?? booking.jobCollection) ??
      (await resolveBookingJobCollection(organizationId, nextJobId)) ??
      undefined
    // Rulebook 1.101.0 (`bookingPersonIdForEdit`): the stored person id is kept unless the person was changed.
    const requestedPerson = updates.operativeId
    const personUpdate = requestedPerson
      ? { operativeId: await bookingOperativeIdForEdit(organizationId, booking.operativeId, requestedPerson) }
      : {}
    const next: Booking = {
      ...booking,
      ...updates,
      ...personUpdate,
      id,
      date: londonMidnight((updates.date as Date | undefined) || booking.date, organizationZoneOr()),
      updatedAt: new Date(),
      ...(jobCollection ? { jobCollection } : {}),
    }
    const payload = serializeBooking(next)
    const captured = captureOrganizationContext()
    // Rulebook §1/§2: only the changed fields (`bookingUpdateWriteFields`); an edit never re-creates a booking
    // that was deleted elsewhere.
    try {
      const replaces = options?.replaces ?? []
      if (replaces.length > 0) {
        // Rulebook 1.41.0 §5: the edit and each replaced delete + tombstone in one batch; an edit of a booking deleted
        // on another device is still refused, never re-created.
        const removed = await commitBookingReplace(firestore, {
          organizationId,
          booking: { collection: 'bookings', bookingId: id },
          replaced: replaces,
          target: { projectId: next.projectId },
          existing: true,
          write: (tx, ref) =>
            addPartialDocumentToBatch(tx, ref, payload, bookingUpdateWriteFields, {
              userId: auth?.currentUser?.uid ?? null,
              base: serializeBooking(booking),
              together: BOOKING_SLOT_WRITE_GROUP,
            }),
        })
        await forgetReplacedBookings(organizationId, removed)
      } else {
        await savePartialDocument(doc(firestore, 'organizations', organizationId, 'bookings', id), payload, bookingUpdateWriteFields, {
          userId: auth?.currentUser?.uid ?? null,
          missing: 'refuse',
          // Diff against the booking this edit started from, so only `updates` are written (never a stale field
          // over another device's change).
          base: serializeBooking(booking),
          together: BOOKING_SLOT_WRITE_GROUP,
        })
      }
    } catch (error: unknown) {
      if (error instanceof MissingDocumentError) {
        set({ bookings: get().bookings.filter((row) => row.id !== id), error: BOOKING_REPLAY_REFUSED_MESSAGE })
        throw new Error(BOOKING_REPLAY_REFUSED_MESSAGE)
      }
      throw error
    }
    if (!organizationContextStillCurrent(organizationId, captured)) return
    set({
      bookings: get().bookings.map((row) => (row.id === id ? next : row)),
    })
    notifyOvertimeReopenedSoon(booking, next)
  },

  deleteBooking: async (id, organizationId) => {
    const firestore = requireDb()
    const removed = get().bookings.find((row) => row.id === id)
    const captured = captureOrganizationContext()
    try {
      const result = await deleteBookingWithTombstone(firestore, { organizationId, collection: 'bookings', bookingId: id })
      forgetOrgPlanDoc('bookings', organizationId, id)
      forgetOrgCollectionDoc('bookings', organizationId, id)
      // From the list as it is now: a colleague's booking may have come in, or another company been opened, meanwhile.
      if (organizationContextStillCurrent(organizationId, captured)) set({ bookings: get().bookings.filter((row) => row.id !== id) })
      if (removed) {
        notifyOvertimeReopenedSoon(removed, null)
        if (result === 'deleted') notifyBookingCancelledSoon(organizationId, removed)
        // Rulebook 1.33.0 §2: a day on a signed or exported timesheet warns (`bookingDeleteSignedTimesheetWarning`);
        // the delete has already gone ahead.
        announceSignedTimesheetDelete({ organizationId, personId: removed.operativeId, date: removed.date })
      }
    } catch (error: unknown) {
      if (organizationContextStillCurrent(organizationId, captured)) set({ error: plainErrorMessage(error, 'Failed to delete booking') })
      throw error
    }
  },
}))


/** A new labour booking (a fresh id, organisation-zone day, its job's collection) for a create or a move (1.39.0). */
async function newBookingRecord(bookingData: Omit<Booking, 'id' | 'createdAt' | 'updatedAt'>, organizationId: string): Promise<Booking> {
  const now = new Date()
  // Rulebook 1.11.0: every booking carries its job's collection (`jobCollection`).
  const jobCollection = bookingData.jobCollection ?? (await resolveBookingJobCollection(organizationId, bookingData.projectId)) ?? undefined
  return {
    ...bookingData,
    id: newUppercaseUuid(),
    date: londonMidnight(bookingData.date instanceof Date ? bookingData.date : new Date(bookingData.date), organizationZoneOr()),
    createdAt: now,
    updatedAt: now,
    organizationId,
    ...(jobCollection ? { jobCollection } : {}),
  }
}

/**
 * Rulebook 1.10.0 §13: the booked person gets `booking_created` (never the booker), and so does a manager booked through
 * the manager schedule (point 66). Best effort, after the write.
 */
export function notifyBookingCreatedSoon(booking: Booking | ManagerSiteBooking): void {
  void (async () => {
    const [{ managerBookingForNotice, notifyBookingCreated }, { useOrgUserStore }, { useOperativeStore }, { useProjectStore }, { useAuthStore }] =
      await Promise.all([
        import('@/lib/notifications/bookingNotices'),
        import('@/lib/stores/siteAuditStore'),
        import('@/lib/stores/operativeStore'),
        import('@/lib/stores/projectStore'),
        import('@/lib/stores/authStore'),
      ])
    const { projects, smallWorks } = useProjectStore.getState()
    const actor = useAuthStore.getState().user
    const created = 'locationType' in booking ? managerBookingForNotice(booking, actor) : booking
    const job = [...projects, ...smallWorks].find((row) => row.id.toLowerCase() === String(created.projectId || '').toLowerCase())
    await notifyBookingCreated({
      booking: created,
      job,
      actor,
      users: useOrgUserStore.getState().users,
      operatives: useOperativeStore.getState().operatives,
      timeZone: organizationZoneOr(),
    })
  })().catch(() => undefined)
}

/** Rulebook 1.138.0 §13: the booker and the job's managers hear that a booking was cancelled. Best effort, after the delete. */
function notifyBookingCancelledSoon(organizationId: string, booking: Booking): void {
  void import('@/lib/notifications/bookingCancelledNotices')
    .then(({ notifyBookingCancelled }) => notifyBookingCancelled(organizationId, { collection: 'bookings', booking }))
    .catch(() => undefined)
}

/** The organisation the booking listener is open for ('' before the first load). */
export function bookingsOrganizationId(): string {
  return bookingDownloadOrgId
}

/** A labour booking moved out by a batched move (1.39.0): its PAYE overtime line reopens, as a delete does. */
export function notifyBookingRemovedSoon(bookingId: string): void {
  const removed = useBookingStore.getState().bookings.find((row) => row.id === bookingId)
  // As `deleteBooking`: the plan and collection caches forget the document, so a later snapshot cannot bring it back.
  const organizationId = removed?.organizationId || bookingDownloadOrgId
  if (organizationId) {
    forgetOrgPlanDoc('bookings', organizationId, bookingId)
    forgetOrgCollectionDoc('bookings', organizationId, bookingId)
  }
  if (!removed) return
  useBookingStore.setState({ bookings: useBookingStore.getState().bookings.filter((row) => row.id !== bookingId) })
  notifyOvertimeReopenedSoon(removed, null)
}

/**
 * Rulebook 1.33.0 §25 (reopen): a changed or deleted booking reopens its PAYE overtime line; the person (and their line
 * manager when the line had been returned) are told. Best effort, after the write; never blocks it.
 */
export function notifyOvertimeReopenedSoon(before: Booking, after: Booking | null): void {
  void (async () => {
    const [{ notifyOvertimeLineReopened }, { overtimeBookingInputs }, { useOrgUserStore }, { useOperativeStore }, { useProjectStore }] =
      await Promise.all([
        import('@/lib/overtime/overtimeReopenNotice'),
        import('@/lib/overtime/overtimeData'),
        import('@/lib/stores/siteAuditStore'),
        import('@/lib/stores/operativeStore'),
        import('@/lib/stores/projectStore'),
      ])
    const { projects, smallWorks } = useProjectStore.getState()
    const timeZone = organizationZoneOr()
    const toInput = (row: Booking) =>
      overtimeBookingInputs({ bookings: [row], managerSiteBookings: [], projects, smallWorks, timeZone })[0] ?? null
    const beforeInput = toInput(before)
    if (!beforeInput || !before.organizationId) return
    await notifyOvertimeLineReopened({
      organizationId: before.organizationId,
      before: beforeInput,
      after: after ? toInput(after) : null,
      organization: useOrganizationDocumentStore.getState().data ?? {},
      timeZone,
      users: useOrgUserStore.getState().users,
      operatives: useOperativeStore.getState().operatives,
    })
  })().catch(() => undefined)
}
