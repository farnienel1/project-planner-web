/**
 * Rulebook 1.138.0 §13 (owner request 22 Dec): "Booking cancelled". Bookings are Book / Edit / Delete only (§2,
 * 1.33.0), so a booking is cancelled when a live booking is DELETED. The person who booked it and the managers of its
 * project or small works each get one row; never the person who deleted it.
 *
 * - Who booked it: the stored `bookedByUserId` (new bookings from 1.138.0); else `bookedBy` (labour bookings only)
 *   read as an id or an email, else as a name exactly one person has (inactive people count, ghosts do not). None or
 *   several → only the job's managers. A manager schedule booking made before 1.138.0 stores nobody.
 * - Nothing for a booking whose status no longer occupies its day, or for a day before `todayDayKey` (tidying history).
 * - The row id is made from the booking and the recipient, so a retry (or an offline replay) never writes two.
 */

import { englishDayKeyText } from './englishText'
import { isGhostUser } from './ghostOperatives'
import { bookingNoticeJobText, leaveRequesterName, notificationDocumentId } from './bookingLeaveNotices'
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { rosterMemberIsOperativeLevel } from './leaveRequests'
import {
  noticePersonName,
  notificationRecipientAccountId,
  type NotificationCatalogueRow,
  type NotificationPerson,
  type NotificationRosterMember,
} from './notificationRecipients'
import { idKey, idText, personIdSet, rosterMemberActive, rosterMemberFor, type PersonRosterRow } from './personIds'
import { jobKind, jobManagerIds, stableManagerId, type JobManagerFields } from './staffAccess'
import { bookingOccupiesDay } from './warningRows'

export const BOOKING_CANCELLED_NOTICE_TYPE = 'booking_cancelled'
export const BOOKING_CANCELLED_NOTICE_TITLE = 'Booking cancelled'

type Names = {
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  displayName?: string | null
  name?: string | null
}

export type BookingCancelledRosterMember = NotificationRosterMember & Names

/** The booking as it was before the delete. */
export type CancelledBooking = {
  id: string
  /** `bookings` or `managerSiteBookings`. */
  collection?: string | null
  /** The stored person id: `operativeId` (labour) or `userId` (manager schedule). */
  personId?: string | null
  /** The booking's organisation day, `YYYY-MM-DD`. */
  dayKey?: string | null
  /** Missing on a manager schedule booking (it occupies its day). */
  status?: string | null
  bookedBy?: string | null
  bookedByUserId?: string | null
  /** Manager schedule bookings: the place, named when the booking is not on a job. */
  locationType?: string | null
  customLocationName?: string | null
}

/** The booking's project or small works; null for Office, Working from home, Site survey and custom places. */
export type CancelledBookingJob = JobManagerFields & {
  id?: string | null
  jobNumber?: string | null
  siteName?: string | null
  /** `projects` or `smallWorks`. */
  collection?: string | null
}

export type BookingCancelledOperativeRow = {
  id: string
  email?: string | null
  linkedUserId?: string | null
  firstName?: string | null
  lastName?: string | null
  isActive?: boolean | null
}

export type BookingCancelledInput = {
  booking: CancelledBooking
  job?: CancelledBookingJob | null
  /** The signed-in person who deleted it (with their names, for the message). */
  actor: (Exclude<NotificationPerson, string | null | undefined> & Names) | null | undefined
  roster: ReadonlyArray<BookingCancelledRosterMember> | null | undefined
  /** `operatives` rows (id, email, names). */
  operatives?: ReadonlyArray<BookingCancelledOperativeRow> | null
  /** `managers` rows (id, email): a job may name its manager by one. */
  managers?: ReadonlyArray<{ id: string; email?: string | null }> | null
  /**
   * Users ids another notice already told about this same delete (an overtime Return tells the person, a direct overtime
   * delete tells the "Hours changed" people): they get no second row.
   */
  alreadyNotifiedUserIds?: ReadonlyArray<string> | null
}

export type BookingCancelledNoticeRow = {
  recipientUserId: string
  id: string
  type: typeof BOOKING_CANCELLED_NOTICE_TYPE
  title: string
  message: string
  dayKey: string
  relatedId: string | null
  catalogue: 'projects' | 'smallWorks' | null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nameKey(value: unknown): string {
  return text(value).replace(/\s+/g, ' ').toLowerCase()
}

function membersOf(input: BookingCancelledInput): BookingCancelledRosterMember[] {
  return (input?.roster || []).filter((member) => member && idText(member.id))
}

/** Operatives rows, and managers rows under their id and their iOS `stableManagerId`: ids that stand for an account. */
function catalogueOf(input: BookingCancelledInput): NotificationCatalogueRow[] {
  const rows: NotificationCatalogueRow[] = []
  for (const row of input.operatives || []) {
    if (row && idText(row.id)) rows.push({ id: row.id, email: row.email ?? null, linkedUserId: row.linkedUserId ?? null })
  }
  for (const row of input.managers || []) {
    if (!row || !idText(row.id)) continue
    rows.push({ id: row.id, email: row.email ?? null })
    rows.push({ id: stableManagerId(row.id), email: row.email ?? null })
  }
  return rows
}

/**
 * The users document of exactly this id, when it can receive a notice: active, not a ghost, not another document's
 * former id. A users id stored at a write names the account that signed in, so it wins over the roster-order pick
 * `notificationRecipientAccountId` makes between two documents on one email (a leftover admin copy beside the live one).
 */
function exactAccount(id: string, members: BookingCancelledRosterMember[]): BookingCancelledRosterMember | null {
  const key = idKey(id)
  const member = members.find((row) => idKey(row.id) === key)
  if (!member || !rosterMemberActive(member) || isGhostUser(member)) return null
  const replaced = members.some(
    (row) => idKey(row.id) !== key && [...(row.formerUserIds ?? []), ...(row.formerIds ?? [])].some((alias) => idKey(alias) === key)
  )
  return replaced ? null : member
}

/** Every id of the person an account id stands for (`personIdSet`), as keys. */
function personKeys(id: string, members: BookingCancelledRosterMember[]): Set<string> {
  const member = members.find((row) => idKey(row.id) === idKey(id))
  return new Set([idKey(id), ...personIdSet(member ?? { id }, members).map(idKey)])
}

/** The account id of who booked it, or '' when it cannot be told. */
function bookerAccountId(
  booking: CancelledBooking,
  members: BookingCancelledRosterMember[],
  catalogue: NotificationCatalogueRow[]
): string {
  const account = (id: string) => idText(exactAccount(id, members)?.id) || notificationRecipientAccountId(id, members, catalogue) || ''
  const stored = text(booking.bookedByUserId)
  if (stored) return account(stored)
  const bookedBy = text(booking.bookedBy)
  if (!bookedBy) return ''
  const byId = account(bookedBy)
  if (byId) return byId
  const key = nameKey(bookedBy)
  // Inactive people count too: a name an inactive person also has does not say who booked it. A ghost never books.
  const matches = members.filter((member) => {
    if (isGhostUser(member)) return false
    if (key.includes('@')) return nameKey(member.email) === key
    const full = [text(member.firstName), text(member.surname) || text(member.lastName)].filter(Boolean).join(' ')
    return [full, member.displayName, member.name].some((name) => nameKey(name) === key)
  })
  if (matches.length === 0) return ''
  // Two users documents of one person are one person; two people with one name are nobody.
  const person = personKeys(matches[0].id, members)
  if (matches.some((member) => !person.has(idKey(member.id)))) return ''
  return notificationRecipientAccountId(matches[0].id, members, catalogue) || ''
}

/**
 * The account ids of the job's managers. An account id in `managerUserIds` that has signed up is kept as it is; the
 * other stored ids (a managers row, an invite placeholder, a leftover document) are resolved, to that same account when
 * they are the same person.
 */
function managerAccountIds(
  job: CancelledBookingJob | null | undefined,
  members: BookingCancelledRosterMember[],
  catalogue: NotificationCatalogueRow[]
): string[] {
  const bare = (id: string) => id.replace(/^user:/i, '')
  const stored = (Array.isArray(job?.managerUserIds) ? job.managerUserIds : []).filter((id): id is string => typeof id === 'string')
  const accounts = stored
    .map((id) => exactAccount(bare(id), members))
    .filter((member): member is BookingCancelledRosterMember => member != null && member.passwordSet !== false)
    .map((member) => idText(member.id))
  return jobManagerIds(job)
    .map((id) => {
      if (accounts.some((account) => idKey(account) === idKey(bare(id)))) return idText(exactAccount(bare(id), members)?.id)
      const resolved = notificationRecipientAccountId(bare(id), members, catalogue)
      if (!resolved) return ''
      const person = personKeys(resolved, members)
      return accounts.find((account) => person.has(idKey(account))) ?? resolved
    })
    .filter((id) => id !== '' && !rosterMemberIsOperativeLevel(members.find((member) => idKey(member.id) === idKey(id))))
}

/**
 * Who is told a booking was cancelled: the person who booked it, then the job's managers (`jobManagerIds`; never
 * someone at the operative level now) — each as their one signed-in account, never the actor under any of their ids,
 * never an inactive person or a ghost, each person once. No admin fallback. The booked person is not told as such; they
 * are when they booked it or manage the job. Pass every users document of the organisation, not one per email.
 */
export function bookingCancelledRecipients(input: BookingCancelledInput): string[] {
  const members = membersOf(input)
  if (members.length === 0 || !input?.booking) return []
  const catalogue = catalogueOf(input)
  const actor = input.actor && members.find((member) => idKey(member.id) === idKey(input.actor?.id))
  const skip = new Set([...personIdSet(input.actor, members), ...personIdSet(actor || null, members)].map(idKey))
  for (const id of input.alreadyNotifiedUserIds || []) {
    if (idText(id)) for (const key of personKeys(idText(id), members)) skip.add(key)
  }
  const out: string[] = []
  for (const id of [bookerAccountId(input.booking, members, catalogue), ...managerAccountIds(input.job, members, catalogue)]) {
    if (!id || skip.has(idKey(id))) continue
    out.push(id)
    for (const key of personKeys(id, members)) skip.add(key)
  }
  return out
}

/** The booked person: their account when they have one, and their name (Operatives list first, as `leaveRequesterName`). */
function bookedPerson(input: BookingCancelledInput, members: BookingCancelledRosterMember[]) {
  const personId = text(input.booking.personId)
  const row =
    (input.operatives || []).find((entry) => entry && idKey(entry.id) === idKey(personId)) ||
    (input.managers || []).find((entry) => entry && idKey(entry.id) === idKey(personId))
  const email = nameKey(row?.email)
  const account =
    rosterMemberFor(personId, members as Array<BookingCancelledRosterMember & PersonRosterRow>) ||
    (email ? members.find((member) => nameKey(member.email) === email) : undefined)
  const listed = leaveRequesterName({
    user: { id: account?.id || personId, email: account?.email || row?.email || null },
    operatives: input.operatives,
    roster: members,
  })
  // `leaveRequesterName` falls back to an email or "Someone"; the account's own name comes before either.
  const fromList = listed !== 'Someone' && !listed.includes('@') ? listed : ''
  const name = fromList || (account ? noticePersonName(account) : text(row?.email))
  return { account, name: name === 'Someone' ? '' : name }
}

/**
 * The rows to write for one deleted booking, ready for `notificationCreateFields` / `notificationCreateDocument`:
 * "Pat Lee has cancelled their booking for C123 Station Rd on 22 Dec 2026." when the person deletes their own booking,
 * else "Pat Lee has cancelled Sam Smith's booking for …". Off a job the place is named ("Office"). Write them after the
 * delete is confirmed, and never for a booking that was already gone, a move to the other booking collection, an undo,
 * or the bookings removed with a deleted person or job. `todayDayKey` is today in the organisation zone.
 */
export function bookingCancelledNotices(
  input: BookingCancelledInput & { todayDayKey?: string | null }
): BookingCancelledNoticeRow[] {
  const booking = input?.booking
  const bookingId = text(booking?.id)
  const dayKey = text(booking?.dayKey)
  if (!bookingId || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return []
  if (text(booking.status) && !bookingOccupiesDay(booking.status)) return []
  const today = text(input.todayDayKey)
  if (today && dayKey < today) return []
  const recipients = bookingCancelledRecipients(input)
  if (recipients.length === 0) return []

  const members = membersOf(input)
  const actorRow = rosterMemberFor(input.actor?.id, members as Array<BookingCancelledRosterMember & PersonRosterRow>)
  const actorName = noticePersonName(input.actor && noticePersonName(input.actor) !== 'Someone' ? input.actor : actorRow)
  const person = bookedPerson(input, members)
  const actorIds = new Set(personIdSet(input.actor, members).map(idKey))
  const actorEmail = nameKey(input.actor?.email)
  const own =
    actorIds.has(idKey(booking.personId)) ||
    (person.account != null && actorIds.has(idKey(person.account.id))) ||
    (!person.account &&
      actorEmail !== '' &&
      (input.operatives || []).some((row) => idKey(row?.id) === idKey(booking.personId) && nameKey(row?.email) === actorEmail))
  const whose = own ? 'their booking' : person.name ? `${person.name}'s booking` : 'a booking'

  const jobId = text(input.job?.id)
  const place = text(booking.locationType)
  const onJob = jobId !== '' || !place || place === 'project' || place === 'small_work'
  const where = onJob
    ? bookingNoticeJobText(input.job)
    : managerSiteBookingDisplayTitle({ locationType: place, customLocationName: booking.customLocationName }, new Map())
  const message = `${actorName} has cancelled ${whose} for ${where} on ${englishDayKeyText(dayKey, 'dayShortMonthYear')}.`

  return recipients.map((recipientUserId) => ({
    recipientUserId,
    id: notificationDocumentId(`bookingCancelled|${bookingId.toUpperCase()}|${recipientUserId}`),
    type: BOOKING_CANCELLED_NOTICE_TYPE,
    title: BOOKING_CANCELLED_NOTICE_TITLE,
    message,
    dayKey,
    relatedId: jobId || null,
    catalogue: jobId && text(input.job?.collection) ? jobKind(input.job as never, text(input.job?.collection)) : null,
  }))
}
