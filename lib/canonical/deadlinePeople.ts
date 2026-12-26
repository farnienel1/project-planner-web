/**
 * The people a job's deadline may be given to (P631, P632): the iPhone's list (`WorkAccess.peopleForJob`), on every
 * app. People who have not joined yet are on it. Whether somebody is told about a deadline stays
 * `deadlineAssignedRecipients`.
 */
import { bookingPersonResolver, type BookingPersonInput } from './bookingPerson'
import { normalizeBookingStatus } from './bookings'
import { compareNameThenId } from './nameOrder'
import { NOTICE_PERSON_UNKNOWN_NAME } from './notificationRecipients'
import { permissionLevelOf } from './permissionLevels'
import { normalizeDocumentId } from './scheduleSources'
import { staffTradeLabel } from './staffTrade'
import { personSignatureName } from './timesheetNotices'
import { isAnonymisedDeletedProfile, listedRosterUsers, type RosterSegmentProfile } from './userRosterSegment'

type Ids = ReadonlyArray<string | null | undefined> | null

export type DeadlinePeopleInput = {
  jobId: string
  /** The organisation's users documents. */
  users: ReadonlyArray<
    RosterSegmentProfile & {
      id: string
      firstName?: string | null
      surname?: string | null
      email?: string | null
      isActive?: boolean | null
      formerUserIds?: readonly string[] | null
      tradeTypePreset?: string | null
      tradeTypeCustom?: string | null
    }
  >
  /** `organizations/{orgId}/userEmails` ids; null when that read failed (`listedRosterUsers`). */
  claimedEmails?: readonly string[] | null
  operatives: BookingPersonInput['operatives']
  managers?: BookingPersonInput['managers']
  bookings: ReadonlyArray<{ operativeId?: string | null; projectId?: string | null; status?: string | null }>
  managerSiteBookings: ReadonlyArray<{ userId?: string | null; locationId?: string | null; locationType?: string | null }>
  tasks: ReadonlyArray<{
    projectId?: string | null
    assignedOperativeId?: string | null
    assignedOperativeIds?: Ids
    assignedManagerId?: string | null
    assignedManagerIds?: Ids
  }>
}

export type DeadlinePersonRow = {
  id: string
  name: string
  /** "On this job", "On this job · Electrician"; anybody else their trade, or "Operative" / "Staff". */
  subtitle: string
  /** Booked on the job (not cancelled) or on one of its tasks. */
  isLive: boolean
}

/** Every active person, those on the job first, each part by name. A deleted profile is never offered. */
export function deadlinePeopleForJob(input: DeadlinePeopleInput): DeadlinePersonRow[] {
  const jobId = normalizeDocumentId(input.jobId)
  const onJob = (id: string | null | undefined) => jobId !== '' && normalizeDocumentId(id) === jobId
  const accountOf = bookingPersonResolver({
    accounts: input.users.map((user) => ({ id: user.id, email: user.email ?? null, formerIds: user.formerUserIds ?? [] })),
    operatives: input.operatives,
    managers: input.managers ?? [],
  })
  const live = new Set<string>()
  const add = (storedId: string | null | undefined) => {
    const { accountId } = accountOf(storedId)
    if (accountId) live.add(accountId)
  }
  for (const row of input.managerSiteBookings) {
    if ((row.locationType === 'project' || row.locationType === 'small_work') && onJob(row.locationId)) add(row.userId)
  }
  for (const row of input.bookings) {
    if (onJob(row.projectId) && normalizeBookingStatus(row.status) !== 'Cancelled') add(row.operativeId)
  }
  for (const task of input.tasks) {
    if (!onJob(task.projectId)) continue
    for (const id of [task.assignedOperativeId, ...(task.assignedOperativeIds ?? []), task.assignedManagerId, ...(task.assignedManagerIds ?? [])]) add(id)
  }
  return listedRosterUsers(input.users, input.claimedEmails)
    .filter((user) => user.isActive !== false && !isAnonymisedDeletedProfile(user))
    .map((user) => {
      const isLive = live.has(user.id)
      const trade = staffTradeLabel(user.tradeTypePreset, user.tradeTypeCustom)
      const known = trade === '—' ? '' : trade
      return {
        id: user.id,
        name: personSignatureName(user),
        subtitle: isLive ? ['On this job', known].filter(Boolean).join(' · ') : known || (permissionLevelOf(user) === 'operative' ? 'Operative' : 'Staff'),
        isLive,
      }
    })
    .sort((a, b) => Number(b.isLive) - Number(a.isLive) || compareNameThenId(a, b))
}

export const DEADLINE_KEPT_PERSON_SUBTITLE = 'Already on this deadline'

/**
 * What a deadline holds that its form has no row for (owner's list, points 39 and 40), so an edit keeps it until somebody
 * takes it off: the people on it who are no longer offered (deactivated, or gone), by the name stored with them, and its
 * site audit when that is not in the list (deleted, or hidden from this person). A form shows these rows before its own,
 * chosen, and saves them like any other. Ids compare without case (§1).
 */
export function deadlineFormKept(input: {
  item: { assigneeUserIds?: ReadonlyArray<string> | null; assignees?: ReadonlyArray<string> | null; siteAuditId?: string | null; siteAuditTitle?: string | null } | null
  /** The rows the form offers (`deadlinePeopleForJob`). */
  people: ReadonlyArray<{ id: string }>
  audits: ReadonlyArray<{ id: string }>
}): { people: DeadlinePersonRow[]; audit: { id: string; title: string } | null } {
  const { item } = input ?? {}
  const offered = (rows: ReadonlyArray<{ id: string }> | null | undefined, id: string) =>
    (rows ?? []).some((row) => normalizeDocumentId(row.id) === normalizeDocumentId(id))
  const people = (item?.assigneeUserIds ?? []).flatMap((id, at) =>
    offered(input.people, id)
      ? []
      : [{ id, name: String(item?.assignees?.[at] ?? '').trim() || NOTICE_PERSON_UNKNOWN_NAME, subtitle: DEADLINE_KEPT_PERSON_SUBTITLE, isLive: false }]
  )
  const auditId = String(item?.siteAuditId ?? '').trim()
  return { people, audit: auditId && !offered(input.audits, auditId) ? { id: auditId, title: String(item?.siteAuditTitle ?? '').trim() } : null }
}
