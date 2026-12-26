/**
 * Rulebook 1.10.0 §13 decision: whichever app creates a labour booking writes `booking_created` to the booked
 * person's account (`bookingCreatedRecipients`, never the booker). relatedId is the job id, the row carries the
 * first booked day and the catalogue.
 *
 * Rulebook 1.123.0 §13 (owner decision 14 Dec): one notice per person per save, listing every booked day, with the
 * rulebook's words, days and row id (`bookingCreatedNotice`, `notificationDocumentId`) — as the iPhone. The web
 * booking store creates a save's bookings one by one, so the bookings created within `BOOKING_NOTICE_GATHER_MS` of
 * each other on the same job by the same booker are gathered, then split into one notice per person.
 */
import { jobKind } from '@/lib/canonical/staffAccess'
import { BOOKING_CREATED_NOTICE_TYPE, bookingBookedByText, bookingCreatedNotices, dayKeyInOrganizationZone } from '@/lib/canonical'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { Booking, Project, User } from '@/types'

/** How long after the last booking of a save its notice waits for more bookings of the same save. */
export const BOOKING_NOTICE_GATHER_MS = 2500

/** What the notice reads of a new booking; `place` for a manager's booking that is not on a job. */
type NewBooking = Pick<Booking, 'id' | 'organizationId' | 'projectId' | 'operativeId' | 'date' | 'bookedBy'> & {
  place?: Pick<ManagerSiteBooking, 'locationType' | 'customLocationName'>
}

type NoticeInput = {
  booking: NewBooking
  job: Project | null | undefined
  actor: User | null
  users: ReadonlyArray<User>
  operatives: ReadonlyArray<{ id: string; email?: string | null }>
  timeZone: string
}

type Pending = { inputs: NoticeInput[]; timer: ReturnType<typeof setTimeout> | null; resolvers: Array<() => void> }

const pending = new Map<string, Pending>()

function gatherKey(input: NoticeInput): string {
  const b = input.booking
  const place = b.projectId ? '' : `${b.place?.locationType ?? ''} ${b.place?.customLocationName ?? ''}`.toLowerCase()
  return [b.organizationId || '', String(b.projectId || '').toLowerCase(), place, b.bookedBy || ''].join('|')
}

/** Point 66: a manager's booking (`managerSiteBookings`) as the notice reads it. */
export function managerBookingForNotice(booking: ManagerSiteBooking, actor: User | null): NewBooking {
  const onJob = booking.locationType === 'project' || booking.locationType === 'small_work'
  return {
    id: booking.id,
    organizationId: booking.organizationId,
    projectId: onJob ? String(booking.locationId ?? '').trim() : '',
    operativeId: booking.userId,
    date: booking.date,
    bookedBy: bookingBookedByText(actor),
    ...(onJob ? {} : { place: { locationType: booking.locationType, customLocationName: booking.customLocationName } }),
  }
}

/**
 * The notices for the bookings of one save (all on the same job, by the same booker): one per person, whichever ids their
 * bookings are filed under (rulebook 1.125.0 §13 `bookingCreatedNotices`).
 */
export function bookingCreatedRows(inputs: ReadonlyArray<NoticeInput>): ReturnType<typeof bookingCreatedNotices> {
  const first = inputs[0]
  if (!first) return []
  return bookingCreatedNotices({
    booked: inputs.map(({ booking }) => {
      const date = booking.date instanceof Date ? booking.date : new Date(booking.date)
      return {
        personId: String(booking.operativeId ?? ''),
        dayKeys: [dayKeyInOrganizationZone(date.toISOString(), first.timeZone)],
        // A second booking of the same day and job is another notice.
        bookingIds: [booking.id],
      }
    }),
    booker: first.actor ? rulebookPerson(first.actor, first.users) : null,
    roster: rulebookRoster(first.users),
    operatives: first.operatives.map((row) => ({ id: row.id, email: row.email ?? null })),
    bookedBy: first.booking.bookedBy || '',
    job: first.job ? { id: first.job.id, jobNumber: first.job.jobNumber, siteName: first.job.siteName } : { id: first.booking.projectId },
    place: first.booking.place ?? null,
  })
}

/** Writes them, each row once. */
export async function notifyBookingsCreated(inputs: ReadonlyArray<NoticeInput>): Promise<void> {
  const first = inputs[0]
  if (!first) return
  await Promise.all(
    bookingCreatedRows(inputs).map((notice) =>
      saveInboxNotification({
        id: notice.id,
        organizationId: first.booking.organizationId || '',
        type: BOOKING_CREATED_NOTICE_TYPE,
        title: notice.title,
        message: notice.message,
        userId: notice.recipientUserId,
        relatedId: first.booking.projectId || null,
        dayKey: notice.dayKey,
        catalogue: first.job ? jobKind(first.job, first.job.collection) : null,
      }).catch(() => undefined)
    )
  )
}

function send(key: string): void {
  const entry = pending.get(key)
  if (!entry) return
  pending.delete(key)
  if (entry.timer) clearTimeout(entry.timer)
  void notifyBookingsCreated(entry.inputs).catch(() => undefined).finally(() => entry.resolvers.forEach((resolve) => resolve()))
}

/** Send every gathered notice now (the page is being hidden or closed, so no notice is lost). */
export function flushBookingNotices(): void {
  for (const key of [...pending.keys()]) send(key)
}

let flushListening = false
function listenForPageHide(): void {
  if (flushListening || typeof window === 'undefined') return
  flushListening = true
  window.addEventListener('pagehide', flushBookingNotices)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushBookingNotices()
  })
}

/**
 * Queue one created booking's notice. Bookings on the same job by the same booker created within
 * `BOOKING_NOTICE_GATHER_MS` of each other become one notice per person; hiding or closing the page sends at once. Every call's
 * promise settles when the notice it joined has been written (or failed).
 */
export function notifyBookingCreated(input: NoticeInput): Promise<void> {
  listenForPageHide()
  const key = gatherKey(input)
  const entry = pending.get(key) || { inputs: [], timer: null, resolvers: [] }
  entry.inputs.push(input)
  if (entry.timer) clearTimeout(entry.timer)
  pending.set(key, entry)
  return new Promise((resolve) => {
    entry.resolvers.push(resolve)
    entry.timer = setTimeout(() => send(key), BOOKING_NOTICE_GATHER_MS)
  })
}
