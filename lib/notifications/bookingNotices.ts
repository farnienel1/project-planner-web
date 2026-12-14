/**
 * Rulebook 1.10.0 §13 decision: whichever app creates a labour booking writes `booking_created` to the booked
 * person's account (`bookingCreatedRecipients`, never the booker). relatedId is the job id, the row carries the
 * first booked day and the catalogue.
 *
 * Rulebook 1.123.0 §13 (owner decision 14 Dec): one notice per person per save, listing every booked day, with the
 * rulebook's words, days and row id (`bookingCreatedNotice`, `notificationDocumentId`) — as the iPhone. The web
 * booking store creates a save's bookings one by one, so the bookings created within `BOOKING_NOTICE_GATHER_MS` of
 * each other for the same person, job and booker are gathered into one notice.
 */
import { jobKind } from '@/lib/canonical/staffAccess'
import { bookingCreatedNotice, bookingCreatedRecipients, dayKeyInOrganizationZone } from '@/lib/canonical'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { Booking, Project, User } from '@/types'

/** How long after the last booking of a save its notice waits for more bookings of the same save. */
export const BOOKING_NOTICE_GATHER_MS = 2500

type NoticeInput = {
  booking: Booking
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
  return [b.organizationId || '', String(b.operativeId || '').toLowerCase(), String(b.projectId || '').toLowerCase(), b.bookedBy || ''].join('|')
}

/** Writes the notice for one person's bookings of one save (all with the same person, job and booker). */
export async function notifyBookingsCreated(inputs: ReadonlyArray<NoticeInput>): Promise<void> {
  const first = inputs[0]
  if (!first) return
  const operativeId = String(first.booking.operativeId ?? '').trim()
  if (!operativeId) return
  const actor = first.actor ? rulebookPerson(first.actor, first.users) : null
  // Rulebook 1.16.0 §13: the booked id (operatives row, former / same-email id, any case) resolves to the person's
  // signed-in account inside the recipient rule (`notificationRecipientAccountId`), one row per person.
  const recipients = bookingCreatedRecipients(
    [operativeId],
    actor,
    rulebookRoster(first.users),
    first.operatives.map((row) => ({ id: row.id, email: row.email ?? null }))
  )
  if (recipients.length === 0) return
  const dayKeys = inputs.map(({ booking }) => {
    const date = booking.date instanceof Date ? booking.date : new Date(booking.date)
    return dayKeyInOrganizationZone(date.toISOString(), first.timeZone)
  })
  await Promise.all(
    recipients.map(async (userId) => {
      const notice = bookingCreatedNotice({
        recipientUserId: userId,
        bookedPersonId: operativeId,
        bookedBy: first.booking.bookedBy || '',
        job: first.job ? { id: first.job.id, jobNumber: first.job.jobNumber, siteName: first.job.siteName } : { id: first.booking.projectId },
        dayKeys,
      })
      if (!notice) return
      await saveInboxNotification({
        id: notice.id,
        organizationId: first.booking.organizationId || '',
        type: 'booking_created',
        title: notice.title,
        message: notice.message,
        userId,
        relatedId: first.booking.projectId,
        dayKey: notice.dayKey,
        catalogue: first.job ? jobKind(first.job, first.job.collection) : null,
      }).catch(() => undefined)
    })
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
 * Queue one created booking's notice. Bookings of the same person, job and booker created within
 * `BOOKING_NOTICE_GATHER_MS` of each other become one notice; hiding or closing the page sends at once. Every call's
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
