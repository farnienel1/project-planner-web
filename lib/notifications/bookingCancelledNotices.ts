/**
 * Rulebook 1.138.0 §13 (owner request 22 Dec): a deleted booking tells the person who booked it and the job's
 * managers ("Booking cancelled"). Who, the words and the row ids are `bookingCancelledNotices`; this file only gathers
 * what the stores hold and writes the rows (`saveInboxNotification`, created once). Best effort, after the delete is
 * confirmed: it never blocks or fails a delete.
 */
import { doc, getDoc } from 'firebase/firestore'
import { bookingCancelledNotices, dayKeyInOrganizationZone, type CancelledBooking } from '@/lib/canonical'
import { db } from '@/lib/firebase/config'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { parseBooking, parseManagerSiteBooking, projectFromJobDocument } from '@/lib/ios-parity/converters'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { Booking, Project, User } from '@/types'

/** The booking as it was before the delete. */
export type RemovedBooking =
  | { collection: 'bookings'; booking: Booking }
  | { collection: 'managerSiteBookings'; booking: ManagerSiteBooking }

function dayKeyOf(date: Date | string, timeZone: string): string {
  return dayKeyInOrganizationZone((date instanceof Date ? date : new Date(date)).toISOString(), timeZone)
}

/** The rulebook's booking and the id of its job ('' for Office, Working from home, Site survey and custom places). */
export function cancelledBookingInput(removed: RemovedBooking, timeZone: string): { booking: CancelledBooking; jobId: string } {
  if (removed.collection === 'bookings') {
    const row = removed.booking
    return {
      booking: {
        id: row.id,
        collection: 'bookings',
        personId: row.operativeId,
        dayKey: dayKeyOf(row.date, timeZone),
        status: String(row.status ?? ''),
        bookedBy: row.bookedBy,
        bookedByUserId: row.bookedByUserId ?? null,
      },
      jobId: String(row.projectId ?? '').trim(),
    }
  }
  const row = removed.booking
  const onJob = row.locationType === 'project' || row.locationType === 'small_work'
  return {
    booking: {
      id: row.id,
      collection: 'managerSiteBookings',
      personId: row.userId,
      dayKey: dayKeyOf(row.date, timeZone),
      bookedByUserId: row.bookedByUserId ?? null,
      locationType: row.locationType,
      customLocationName: row.customLocationName ?? null,
    },
    jobId: onJob ? String(row.locationId ?? '').trim() : '',
  }
}

export type BookingCancelledWriteInput = {
  organizationId: string
  removed: RemovedBooking
  job: Project | null | undefined
  actor: User | null
  /** Every users document of the organisation (`rosterDocumentsFor`), not the roster folded by email. */
  users: ReadonlyArray<User>
  operatives: ReadonlyArray<{ id: string; email?: string | null; linkedUserId?: string | null; firstName?: string | null; lastName?: string | null; isActive?: boolean }>
  managers: ReadonlyArray<{ id: string; email?: string | null }>
  timeZone: string
  now?: Date
  /** Users ids another notice already told about this same delete. */
  alreadyNotifiedUserIds?: ReadonlyArray<string>
}

/** The rows for one deleted booking (`bookingCancelledNotices`), from the web's own shapes. */
export function bookingCancelledRows(input: BookingCancelledWriteInput): ReturnType<typeof bookingCancelledNotices> {
  const { booking, jobId } = cancelledBookingInput(input.removed, input.timeZone)
  const named = (user: User) => ({ firstName: user.firstName, surname: user.surname })
  return bookingCancelledNotices({
    booking,
    job: input.job
      ? { ...(input.job as unknown as Record<string, unknown>), id: input.job.id, collection: input.job.collection ?? input.removed.booking.jobCollection ?? null }
      : jobId
        ? { id: jobId, collection: input.removed.booking.jobCollection ?? null }
        : null,
    actor: input.actor ? { ...rulebookPerson(input.actor, input.users), ...named(input.actor) } : null,
    roster: rulebookRoster(input.users).map((person) => {
      const user = input.users.find((row) => row.id === person.id)
      return user ? { ...person, ...named(user) } : person
    }),
    operatives: input.operatives.map((row) => ({
      id: row.id,
      email: row.email ?? null,
      linkedUserId: row.linkedUserId ?? null,
      firstName: row.firstName ?? null,
      lastName: row.lastName ?? null,
      isActive: row.isActive ?? null,
    })),
    managers: input.managers.map((row) => ({ id: row.id, email: row.email ?? null })),
    todayDayKey: dayKeyInOrganizationZone((input.now ?? new Date()).toISOString(), input.timeZone),
    alreadyNotifiedUserIds: input.alreadyNotifiedUserIds ?? null,
  })
}

async function findJob(organizationId: string, removed: RemovedBooking, jobId: string, loaded: ReadonlyArray<Project>): Promise<Project | null> {
  if (!jobId) return null
  const held = loaded.find((row) => row.id.toLowerCase() === jobId.toLowerCase())
  if (held || !db) return held ?? null
  // The job lists may not be loaded on this screen: its managers are read from the job itself.
  const collections = removed.booking.jobCollection ? [removed.booking.jobCollection] : (['projects', 'smallWorks'] as const)
  for (const name of collections) {
    const snap = await getDoc(doc(db, 'organizations', organizationId, name, jobId)).catch(() => null)
    if (snap?.exists()) return { ...projectFromJobDocument(snap.id, snap.data() as Record<string, unknown>, organizationId), collection: name }
  }
  return null
}

/** How long the notice waits for a list the screen had not loaded. */
const LISTS_WAIT_MS = 10_000

/** Resolves when the load does, fails or runs out of time: the notice then goes to the people already known. */
async function settled(load: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([load.then(() => undefined, () => undefined), new Promise<void>((resolve) => (timer = setTimeout(resolve, LISTS_WAIT_MS)))])
  clearTimeout(timer)
}

/** Write the "Booking cancelled" rows for a booking that has just been deleted. */
export async function notifyBookingCancelled(
  organizationId: string,
  removed: RemovedBooking,
  options: { alreadyNotifiedUserIds?: ReadonlyArray<string> } = {}
): Promise<void> {
  if (!organizationId) return
  const [{ rosterDocumentsFor, useOrgUserStore }, { useOperativeStore }, { useProjectStore }, { useAuthStore }] = await Promise.all([
    import('@/lib/stores/siteAuditStore'),
    import('@/lib/stores/operativeStore'),
    import('@/lib/stores/projectStore'),
    import('@/lib/stores/authStore'),
  ])
  const timeZone = organizationZoneOr()
  const { projects, smallWorks } = useProjectStore.getState()
  const actor = useAuthStore.getState().user
  // Read per list only while it is this organisation's: the lists may load, or the company be switched, meanwhile.
  const roster = () => {
    const state = useOrgUserStore.getState()
    return state.rosterLoadedOrgId === organizationId || state.rosterDocumentsOrgId === organizationId ? rosterDocumentsFor(state, organizationId) : null
  }
  const operativeRows = () => (useOperativeStore.getState().operativesLoadedOrgId === organizationId ? useOperativeStore.getState().operatives : null)
  const managerRows = () => (useOperativeStore.getState().managersLoadedOrgId === organizationId ? useOperativeStore.getState().managers : null)
  const before = { users: roster(), operatives: operativeRows(), managers: managerRows() }
  // Not every screen that deletes a booking loads these (Overtime, My Schedule, the timesheet review). Never for a
  // company that is no longer open (switched before the delete was confirmed): these loads fill the shared stores and
  // move their listeners, so they would replace the open company's lists.
  const loads: Promise<unknown>[] = []
  const load = (missing: boolean, start: () => Promise<unknown>) => {
    if (missing && liveResultStillCurrent(organizationId)) loads.push(start())
  }
  load(useOrgUserStore.getState().rosterDocumentsOrgId !== organizationId, () => useOrgUserStore.getState().loadUsers(organizationId))
  load(!before.operatives, () => useOperativeStore.getState().loadOperatives(organizationId))
  load(!before.managers, () => useOperativeStore.getState().loadManagers(organizationId))
  const [job] = await Promise.all([
    findJob(organizationId, removed, cancelledBookingInput(removed, timeZone).jobId, [...projects, ...smallWorks]),
    ...loads.map(settled),
  ])
  const users = roster() ?? before.users ?? []
  const operatives = operativeRows() ?? before.operatives ?? []
  const managers = managerRows() ?? before.managers ?? []
  const rows = bookingCancelledRows({ organizationId, removed, job, actor, users, operatives, managers, timeZone, ...options })
  await Promise.all(
    rows.map((row) =>
      saveInboxNotification({
        id: row.id,
        organizationId,
        type: row.type,
        title: row.title,
        message: row.message,
        userId: row.recipientUserId,
        relatedId: row.relatedId,
        dayKey: row.dayKey,
        catalogue: row.catalogue,
      }).catch(() => undefined)
    )
  )
}

/** The same, from the stored document of the deleted booking (timesheet review ✕, overtime deletes). */
export async function notifyBookingDocumentCancelled(
  organizationId: string,
  collection: string,
  bookingId: string,
  data: Record<string, unknown> | null | undefined,
  options: { alreadyNotifiedUserIds?: ReadonlyArray<string> } = {}
): Promise<void> {
  if (!data) return
  if (collection === 'managerSiteBookings') {
    const parsed = parseManagerSiteBooking(bookingId, data, organizationId)
    if (parsed.ok) await notifyBookingCancelled(organizationId, { collection, booking: parsed.value }, options)
    return
  }
  if (collection !== 'bookings') return
  const parsed = parseBooking(bookingId, data, organizationId)
  if (parsed.ok) await notifyBookingCancelled(organizationId, { collection, booking: parsed.value }, options)
}
