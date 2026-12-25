/**
 * Rulebook 1.118.0 §6 (P16): the people, places and leave lookups the one Daily Overview builder (`dailyOverviewDay`)
 * needs, moved unchanged from the web app so every platform runs them:
 *
 * - `findUserByAnyId`, `rosterDisplayName`, `isRoleOnlyPersonName` (web `lib/staff/userRosterUtils.ts`);
 * - `overviewPersonName`, `overviewHolidayName` (web `lib/daily-overview/dailyOverviewToday.ts`);
 * - `labourPersonFromUser`, `labourRosterOperative` (web `lib/warnings/unbookedLabourWarnings.ts`);
 * - `warningScopeRoster`, `orgDailyOverviewScope` (web `lib/warnings/warningScopeRoster.ts`);
 * - `bookingRowPeople`, `bookingRowUserResolver`, `bookingRowUserId` (web `lib/daily-overview/bookingRowUser.ts`);
 * - `leavePeopleFrom` and the day keys of `leaveCoverageWarningsForDays` (web `lib/warnings/leaveCoverageWarnings.ts`),
 *   here `leaveCoverageRowsForDays` over bookings that already carry their organisation-zone day key;
 * - `managerSiteBookingDisplayTitle` (web `lib/scheduling/managerSiteBookingUtils.ts`);
 * - `holidayRecordDayKeys`, `holidayRecordLabourInput` (web `lib/annualLeave/holidayDayKeys.ts`, with the zone an
 *   argument);
 * - the subcontractor booking-people helpers (web `lib/subcontractors/bookingPeople.ts`).
 *
 * The web files re-export these (or wrap them with the open organisation's zone), so every other web caller is
 * unchanged. Input shapes are the fields each function reads, as the rulebook readers give them.
 */

import { rosterAliasIdsFor, resolveBookingPerson, type BookingPersonInput } from './bookingPerson'
import { bookingJobLabel, normalizeBookingStatus } from './bookings'
import { holidayDocumentDayKey, labourHolidayInput } from './holidayDocument'
import { leaveCoverageRows, type LeaveCoverageRow, type LeavePerson } from './leaveCoverage'
import { normalizeHolidayTimeSlot } from './leaveRequests'
import { isPlaceholderOperativeRow } from './operativeQualifications'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from './organizationSettings'
import type { PayrollTimePolicyState } from './payrollPolicySchedule'
import { normalizeDocumentId } from './scheduleSources'
import {
  WARNING_SCOPE_ALL,
  dailyOverviewScopeFor,
  jobsByIdAnyCase,
  type DailyOverviewScope,
  type JobAccessViewer,
  type WarningScopeRosterRow,
} from './staffAccess'
import { isBookablePerson } from './userRosterSegment'
import { bookingOccupiesDay, type LabourPerson, type RosterOperative } from './warningRows'

// MARK: - Input shapes (the fields read, as the rulebook readers give them)

/** A `users/{uid}` document as `parseUserDocument` gives it (web `User`): the fields Daily Overview reads. */
export type OverviewUser = {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  name?: string | null
  displayName?: string | null
  isActive?: boolean | null
  passwordSet?: boolean | null
  status?: string | null
  role?: string | null
  isSuperAdmin?: boolean | null
  permissions?: { adminAccess?: boolean | null; manager?: boolean | null; operativeMode?: boolean | null } | null
  formerUserIds?: ReadonlyArray<string> | null
  sameEmailUserIds?: ReadonlyArray<string> | null
  ghost?: boolean | null
  mobileNumber?: string | null
  assignedManagerUserIds?: ReadonlyArray<string> | null
  assignedManagerUserId?: string | null
  hasNoLineManager?: boolean | null
}

/** An `operatives/{id}` row as `parseOperativeDocument` gives it: the fields Daily Overview reads. */
export type OverviewOperative = {
  id: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  isActive?: boolean | null
  linkedUserId?: string | null
  qualifications?: ReadonlyArray<unknown> | null
  qualificationCertificateURLs?: Record<string, unknown> | null
  qualificationExpiryDates?: Record<string, unknown> | null
}

type Aliases = Readonly<Record<string, string>> | null | undefined

// MARK: - Names (web lib/staff/userRosterUtils.ts)

/** A label that is only a role is not a person's name. */
export function isRoleOnlyPersonName(value: string): boolean {
  return /^(manager|admin|operative|user)$/i.test(value.trim())
}

/** The users document with this id (any letter case), else the one the roster fold kept for it (`aliases`). */
export function findUserByAnyId<T extends { id: string }>(
  users: readonly T[],
  userId: string,
  aliases?: Record<string, string>
): T | undefined {
  const needle = userId.trim()
  if (!needle) return undefined
  const direct = users.find((user) => user.id === needle || user.id.toLowerCase() === needle.toLowerCase())
  if (direct) return direct
  const keptId =
    aliases?.[needle] ||
    aliases?.[needle.toLowerCase()] ||
    Object.entries(aliases || {}).find(([alias]) => alias.toLowerCase() === needle.toLowerCase())?.[1]
  if (!keptId || keptId === needle) return undefined
  return users.find((user) => user.id === keptId || user.id.toLowerCase() === keptId.toLowerCase())
}

/** Name for a roster row. A bare role word is not used in place of a missing name. */
export function rosterDisplayName(
  user: { firstName?: string | null; surname?: string | null; email?: string | null } | null | undefined
): string {
  if (!user) return ''
  const name = `${user.firstName || ''} ${user.surname || ''}`.trim()
  if (name && !isRoleOnlyPersonName(name)) return name
  const email = (user.email || '').trim()
  if (email && !isRoleOnlyPersonName(email)) return email
  return ''
}

/** A roster person's name for a manager site booking row (Office, WFH, site survey, custom). */
export function overviewPersonName(
  userId: string,
  users: readonly OverviewUser[],
  aliases?: Record<string, string>
): string {
  const user = findUserByAnyId(users, userId, aliases)
  return rosterDisplayName(user)
}

/** The name on an annual leave row: the account, else the operatives row, else "Team member". */
export function overviewHolidayName(
  booking: { userId?: string | null; operativeId?: string | null },
  users: readonly OverviewUser[],
  operatives: ReadonlyArray<{ id: string; firstName?: string | null; lastName?: string | null }>,
  aliases?: Record<string, string>
): string {
  if (booking.userId) {
    const named = overviewPersonName(booking.userId, users, aliases)
    if (named) return named
  }
  if (booking.operativeId) {
    const op = operatives.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(booking.operativeId))
    if (op) {
      const named = rosterDisplayName({ firstName: op.firstName, surname: op.lastName, email: '' })
      if (named) return named
    }
  }
  return 'Team member'
}

// MARK: - Labour people (web lib/warnings/unbookedLabourWarnings.ts)

/** A `users` document → the rulebook's `LabourPerson`. Warnings, Daily Overview, and the scheduling picker map here. */
export function labourPersonFromUser(user: OverviewUser, userIdAliases?: Aliases): LabourPerson {
  // Rulebook 1.31.0 §5 (audit finding 4): the roster fold's same-email ids (`userIdAliases`: duplicate id → the kept
  // id) are this person's too, so a booking or leave stored under their other users document still counts.
  const sameEmail = Object.entries(userIdAliases || {})
    .filter(([alias, kept]) => kept === user.id && alias !== user.id)
    .map(([alias]) => alias)
  return {
    id: user.id,
    email: user.email as string,
    name: `${user.firstName || ''} ${user.surname || ''}`.trim() || user.email || user.id,
    isActive: Boolean(user.isActive),
    passwordSet: user.passwordSet === true,
    status: user.status,
    isOperativeMode: Boolean(user.permissions?.operativeMode),
    isManager: Boolean(user.permissions?.manager),
    isAdmin: Boolean(user.permissions?.adminAccess) || user.role === 'admin',
    isSuperAdmin: Boolean(user.isSuperAdmin),
    formerIds: [...(user.formerUserIds ?? []), ...sameEmail],
    // Rulebook 1.34.0: a ghost operative counts as signed up for unbooked labour (no login by design).
    ghost: user.ghost === true,
  }
}

/** An `operatives` row → the rulebook's `RosterOperative`. */
export function labourRosterOperative(operative: OverviewOperative): RosterOperative {
  return {
    id: operative.id,
    email: operative.email as string,
    name: `${operative.firstName} ${operative.lastName}`.trim() || operative.email || 'Operative',
    isActive: operative.isActive !== false,
    isPlaceholder: isPlaceholderOperativeRow(operative),
    profileWeight:
      (operative.qualifications?.length ?? 0) +
      Object.keys(operative.qualificationCertificateURLs || {}).length +
      Object.keys(operative.qualificationExpiryDates || {}).length,
  }
}

// MARK: - Scope (web lib/warnings/warningScopeRoster.ts)

/**
 * `users` documents as `warningScopeFor` reads them (rulebook 1.31.0 §5): ids, email, active flag, level flags and the
 * line-manager fields, with the roster fold's same-email ids (`userIdAliases`: duplicate id → kept id) on the person
 * kept, so the viewer's reports and their own ids are found under every users document.
 */
export function warningScopeRoster(users: ReadonlyArray<OverviewUser>, userIdAliases?: Aliases): WarningScopeRosterRow[] {
  return users.map((user) => ({
    id: user.id,
    email: user.email,
    isActive: user.isActive,
    role: user.role ?? null,
    isSuperAdmin: user.isSuperAdmin ?? null,
    adminAccess: user.permissions?.adminAccess ?? null,
    manager: user.permissions?.manager ?? null,
    operativeMode: user.permissions?.operativeMode ?? null,
    formerUserIds: user.formerUserIds ?? [],
    sameEmailUserIds: Object.entries(userIdAliases || {})
      .filter(([alias, kept]) => kept === user.id && alias !== user.id)
      .map(([alias]) => alias),
    assignedManagerUserIds: user.assignedManagerUserIds ?? null,
    assignedManagerUserId: user.assignedManagerUserId ?? null,
    hasNoLineManager: user.hasNoLineManager ?? null,
  }))
}

/**
 * The viewer's Daily Overview scope (`dailyOverviewScopeFor`, rulebook 1.33.0 §6): admins everything; a manager only
 * themselves and their reports (no job part). No viewer → everything.
 */
export function orgDailyOverviewScope(input: {
  viewer?: JobAccessViewer | null
  users: ReadonlyArray<OverviewUser>
  userIdAliases?: Aliases
  operatives: ReadonlyArray<{ id: string; email?: string | null }>
  enforcedReads?: boolean
}): DailyOverviewScope {
  if (!input.viewer) return WARNING_SCOPE_ALL
  return dailyOverviewScopeFor({
    viewer: input.viewer,
    roster: warningScopeRoster(input.users, input.userIdAliases),
    operatives: input.operatives.map((operative) => ({ id: operative.id, email: operative.email })),
    enforced: input.enforcedReads === true,
  })
}

// MARK: - Which account a labour booking is (web lib/daily-overview/bookingRowUser.ts)

export type BookingRowUserInput = {
  operatives: ReadonlyArray<{ id: string; email?: string | null; linkedUserId?: string | null }>
  users: ReadonlyArray<{ id: string; email?: string | null; formerUserIds?: ReadonlyArray<string> | null }>
  userIdAliases?: Aliases
}

export function bookingRowPeople(input: BookingRowUserInput): BookingPersonInput {
  return {
    accounts: input.users.map((user) => ({
      id: user.id,
      email: user.email ?? null,
      formerIds: user.formerUserIds ?? [],
      aliasIds: rosterAliasIdsFor(user.id, input.userIdAliases ?? null),
    })),
    operatives: input.operatives.map((row) => ({ id: row.id, email: row.email ?? null })),
  }
}

/**
 * Guardrail 1: a resolver for many bookings — the people input is built once, then each stored `operativeId` is
 * resolved to the account it names (`resolveBookingPerson`: the row's `linkedUserId`, then a users document under the
 * stored id, then a non-blank email), or undefined when it names no account.
 */
export function bookingRowUserResolver(input: BookingRowUserInput): (operativeId: string | null | undefined) => string | undefined {
  const people = bookingRowPeople(input)
  const rowsById = new Map(input.operatives.map((entry) => [normalizeDocumentId(entry.id), entry]))
  return (operativeId) => {
    const stored = (operativeId || '').trim()
    if (!stored) return undefined
    const linked = (rowsById.get(normalizeDocumentId(stored))?.linkedUserId || '').trim()
    if (linked) {
      const viaLink = resolveBookingPerson(linked, people).accountId
      if (viaLink) return viaLink
    }
    return resolveBookingPerson(stored, people).accountId ?? undefined
  }
}

/** The account id the booking's stored `operativeId` names, or undefined when it names no account. */
export function bookingRowUserId(operativeId: string | null | undefined, input: BookingRowUserInput): string | undefined {
  return bookingRowUserResolver(input)(operativeId)
}

// MARK: - Places (web lib/scheduling/managerSiteBookingUtils.ts)

/** A job as the place title reads it. */
type TitledJob = { id: string; jobNumber?: string | null; siteName?: string | null }

/**
 * How a caller names the jobs of a manager site booking: the job list (title "number site"), an object of job id →
 * title, or a Map of the same (web). The packed script takes the first two (plain JSON).
 */
export type ManagerSiteBookingJobs = ReadonlyArray<TitledJob> | Readonly<Record<string, string>> | ReadonlyMap<string, string>

/** A job's "number site" ("C123 Station Rd"); the part it has when the other is blank. */
function jobNumberSite(job: { jobNumber?: string | null; siteName?: string | null }): string {
  return `${job.jobNumber ?? ''} ${job.siteName ?? ''}`.trim()
}

function managerSiteJobTitle(jobs: ManagerSiteBookingJobs | null | undefined, jobId: string): string | undefined {
  if (!jobs) return undefined
  if (jobs instanceof Map) return jobs.get(jobId)
  // The first of two rows with one id wins; the job's id in any letter case (§1 "Job keys").
  const titles = Array.isArray(jobs)
    ? (jobs as ReadonlyArray<TitledJob>).filter(Boolean).reverse().map((job) => [job.id, jobNumberSite(job)] as const)
    : Object.entries(jobs as Readonly<Record<string, string>>)
  return jobsByIdAnyCase(titles).get(jobId)
}

/**
 * The title of a manager site booking: "Office", "Working from home", "Site survey", the custom place, or its job's
 * title from `jobs` ("Project" / "Small work" for a job not in it).
 */
export function managerSiteBookingDisplayTitle(
  booking: { locationType?: string | null; locationId?: string | null; customLocationName?: string | null },
  jobs?: ManagerSiteBookingJobs | null
): string {
  switch (booking.locationType) {
    case 'office':
      return 'Office'
    case 'working_from_home':
      return 'Working from home'
    case 'site_survey':
      return 'Site survey'
    case 'custom':
      return booking.customLocationName?.trim() || 'Custom location'
    case 'project':
    case 'small_work':
      if (booking.locationId) {
        return managerSiteJobTitle(jobs, booking.locationId) || (booking.locationType === 'small_work' ? 'Small work' : 'Project')
      }
      return booking.locationType === 'small_work' ? 'Small work' : 'Project'
    default:
      return 'Booking'
  }
}

// MARK: - Leave day keys (web lib/annualLeave/holidayDayKeys.ts)

/** A leave record with its stored instants and, when the reader kept them, its organisation-zone day keys. */
export type OverviewHolidayDates = {
  startDate?: unknown
  endDate?: unknown
  startDayKey?: string | null
  endDayKey?: string | null
  dayKeyTimeZone?: string | null
}

/**
 * The record's first and last leave day in `timeZone` (rulebook §9): the parsed day keys when they were read in this
 * zone, else the stored dates through `holidayDocumentDayKey` (one rule either way).
 */
export function holidayRecordDayKeys(booking: OverviewHolidayDates, timeZone: string): { startDayKey: string; endDayKey: string } {
  const zone = timeZone
  if (booking.startDayKey && booking.endDayKey && (!booking.dayKeyTimeZone || booking.dayKeyTimeZone === zone)) {
    return { startDayKey: booking.startDayKey, endDayKey: booking.endDayKey }
  }
  const start = holidayDocumentDayKey(booking.startDate, zone)
  const end = holidayDocumentDayKey(booking.endDate, zone) || start
  return end < start ? { startDayKey: end, endDayKey: start } : { startDayKey: start, endDayKey: end }
}

/** The `unbookedLabourRows` / leave coverage holiday input (`labourHolidayInput`) for a record. */
export function holidayRecordLabourInput(
  booking: OverviewHolidayDates & { id: string; userId?: string | null; operativeId?: string | null; timeSlot?: unknown; status?: unknown },
  timeZone: string
) {
  const { startDayKey, endDayKey } = holidayRecordDayKeys(booking, timeZone)
  return labourHolidayInput({
    id: booking.id,
    userId: booking.userId ?? null,
    operativeId: booking.operativeId ?? null,
    startDayKey,
    endDayKey,
    timeSlot: normalizeHolidayTimeSlot(booking.timeSlot as string),
    approved: String(booking.status).toLowerCase() === 'approved',
  })
}

// MARK: - Leave coverage for a range of days (web lib/warnings/leaveCoverageWarnings.ts)

function emailKey(value: string | null | undefined): string {
  return String(value || '').trim().toLowerCase()
}

/** One person per account; operative profiles join the account that shares their email. */
export function leavePeopleFrom(
  users: ReadonlyArray<OverviewUser>,
  operatives: ReadonlyArray<OverviewOperative>,
  userIdAliases: Aliases = null
): LeavePerson[] {
  // Rulebook 1.53.0: every id a person goes by — stored former / same-email ids and the roster fold's aliases.
  const aliasesByKept = new Map<string, string[]>()
  for (const [alias, kept] of Object.entries(userIdAliases || {})) {
    if (!alias || !kept || alias === kept) continue
    const list = aliasesByKept.get(kept) || []
    list.push(alias)
    aliasesByKept.set(kept, list)
  }
  const operativeIdsByEmail = new Map<string, string[]>()
  for (const operative of operatives) {
    if (isPlaceholderOperativeRow(operative)) continue
    const email = emailKey(operative.email)
    if (!email) continue
    const list = operativeIdsByEmail.get(email) || []
    list.push(operative.id)
    operativeIdsByEmail.set(email, list)
  }

  const people: LeavePerson[] = []
  const claimedEmails = new Set<string>()
  // Rulebook 1.102.0 (review of #486, N2): only people who can be booked (`isBookablePerson`: not pending, not inactive,
  // not an anonymised profile) — a leave-cover row's "Book the AM / PM" opens Book labour, which lists only them. Their
  // email is still claimed, so an Operatives row on it is not listed as a second person.
  for (const user of users) {
    const email = emailKey(user.email)
    if (!isBookablePerson(user)) {
      if (email) claimedEmails.add(email)
      continue
    }
    const name = `${user.firstName || ''} ${user.surname || ''}`.trim() || user.email || user.id
    people.push({
      personKey: user.id,
      name,
      userId: user.id,
      operativeIds: email ? operativeIdsByEmail.get(email) || [] : [],
      // The fold's aliases are sorted: `userIdAliases` is an object, and a phone does not keep its fields' order.
      aliasUserIds: [...(user.formerUserIds || []), ...(user.sameEmailUserIds || []), ...(aliasesByKept.get(user.id) || []).sort()].filter(
        (id) => id && id !== user.id
      ),
    })
    if (email) claimedEmails.add(email)
  }
  for (const operative of operatives) {
    if (isPlaceholderOperativeRow(operative)) continue
    const email = emailKey(operative.email)
    if (email && claimedEmails.has(email)) continue
    if (email) claimedEmails.add(email)
    people.push({
      personKey: operative.id,
      name: `${operative.firstName ?? ''} ${operative.lastName ?? ''}`.trim() || operative.email || 'Operative',
      userId: null,
      operativeIds: email ? operativeIdsByEmail.get(email) || [operative.id] : [operative.id],
    })
  }
  return people
}

/** A labour booking with its organisation-zone day key (`dayKey` of its stored instant). */
export type LeaveCoverageLabourBooking = {
  id: string
  operativeId?: string | null
  projectId?: string | null
  status?: unknown
  dayKey: string
  timeSlot?: unknown
  workStartTime?: string | null
  workEndTime?: string | null
}

/** A manager site booking with its organisation-zone day key. It stores no status, so none is read (§8). */
export type LeaveCoveragePlaceBooking = {
  id: string
  userId?: string | null
  dayKey: string
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
}

export type LeaveCoverageRowsForDaysInput = {
  bookings: ReadonlyArray<LeaveCoverageLabourBooking>
  managerSiteBookings?: ReadonlyArray<LeaveCoveragePlaceBooking> | null
  operatives: ReadonlyArray<OverviewOperative>
  users: ReadonlyArray<OverviewUser>
  projects: ReadonlyArray<{ id: string; jobNumber?: string | null; siteName?: string | null }>
  /** The leave records as `labourHolidayInput` gives them (`holidayRecordLabourInput`). */
  leave: ReadonlyArray<ReturnType<typeof holidayRecordLabourInput>>
  includeWeekends: boolean
  excludedUserIds?: readonly string[] | null
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.23.0: the whole working-hours state, so each day uses the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  /** First and last organisation-zone day keys to scan, inclusive. */
  startDayKey: string
  endDayKey: string
  /** The organisation zone `leaveCoverageRows` reads the days in (London when none). */
  timeZone?: string | null
  /** Folded same-email `users` id → the id the roster kept (rulebook 1.53.0: leave under either id counts). */
  userIdAliases?: Aliases
  /** Rulebook 1.120.0 §5: the region's bank holidays; no "Half-day unbooked" row on them (`leaveCoverageRows`). */
  bankHolidayDayKeys?: ReadonlyArray<string> | null
}

/**
 * `leaveCoverageRows` (rulebook §5 / §9) for a range of organisation days. Shared by the Warnings scan, Book labour and
 * Daily Overview (one day), so all three list the same rows. Bookings carry their organisation-zone day key.
 */
export function leaveCoverageRowsForDays(input: LeaveCoverageRowsForDaysInput): LeaveCoverageRow[] {
  const { startDayKey, endDayKey } = input
  const inRange = (key: string): boolean => key >= startDayKey && key <= endDayKey
  const projectsById = jobsByIdAnyCase(input.projects.map((project) => [project.id, jobNumberSite(project)]))
  return leaveCoverageRows({
    timeZone: input.timeZone,
    startDayKey,
    endDayKey,
    day: input.payrollPolicyState ?? input.payrollPolicy ?? DEFAULT_PAYROLL_POLICY,
    includeWeekends: input.includeWeekends,
    excludedUserIds: input.excludedUserIds,
    bankHolidayDayKeys: input.bankHolidayDayKeys ?? null,
    people: leavePeopleFrom(input.users, input.operatives, input.userIdAliases ?? null),
    // Parsed day keys from `parseHolidayDocument` (rulebook §9), never recomputed here.
    leave: input.leave,
    bookings: [
      ...input.bookings
        .filter(
          (booking) =>
            bookingOccupiesDay(normalizeBookingStatus(booking.status) ?? booking.status) &&
            Boolean(booking.operativeId) &&
            inRange(booking.dayKey)
        )
        .map((booking) => ({
          id: booking.id,
          personId: booking.operativeId as string,
          kind: 'operative' as const,
          dayKey: booking.dayKey,
          timeSlot: String(booking.timeSlot),
          workStartTime: booking.workStartTime as string | undefined,
          workEndTime: booking.workEndTime as string | undefined,
          label: bookingJobLabel(projectsById.get(booking.projectId as string)),
        })),
      ...(input.managerSiteBookings || [])
        .filter((booking) => Boolean(booking.userId) && inRange(booking.dayKey))
        .map((booking) => ({
          id: booking.id,
          personId: booking.userId as string,
          kind: 'manager' as const,
          dayKey: booking.dayKey,
          timeSlot: booking.timeSlot as string,
          workStartTime: booking.workStartTime as string | undefined,
          workEndTime: booking.workEndTime as string | undefined,
          label: managerSiteBookingDisplayTitle(booking, projectsById),
        })),
    ],
  })
}

// MARK: - Subcontractor booking people (web lib/subcontractors/bookingPeople.ts)

export type SubcontractorFirmContacts = {
  id: string
  name: string
  contacts?: { id: string; name: string }[]
}

export function normalizeRecordId(id: string | undefined | null): string {
  const raw = String(id || '').trim().toUpperCase()
  if (!raw) return ''
  const compact = raw.replace(/-/g, '')
  if (/^[0-9A-F]{32}$/.test(compact)) return compact
  return raw
}

export function idsMatch(a?: string | null, b?: string | null): boolean {
  const left = normalizeRecordId(a)
  const right = normalizeRecordId(b)
  return Boolean(left) && left === right
}

export function findSubcontractorFirm<T extends { id: string }>(firms: T[] | undefined, id?: string | null): T | undefined {
  if (!firms?.length) return undefined
  return firms.find((row) => idsMatch(row.id, id))
}

export function parseBookedPeopleFields(data: Record<string, unknown> | undefined | null): {
  bookedContactIds: string[]
  bookedOperativeNames: string[]
} {
  if (!data) return { bookedContactIds: [], bookedOperativeNames: [] }
  return {
    bookedContactIds: parseIdList(data.bookedContactIds ?? data.contactIds ?? data.bookedContacts ?? data.operativeIds),
    bookedOperativeNames: parseNameList(data.bookedOperativeNames ?? data.operativeNames ?? data.bookedNames ?? data.contactNames),
  }
}

/** The named people on a subcontractor booking: its stored names, else its contacts' names from the firm. */
export function resolveSubcontractorBookingPeople(
  booking: { bookedContactIds?: string[]; bookedOperativeNames?: string[] },
  firm?: SubcontractorFirmContacts | null
): string[] {
  const fromNames = (booking.bookedOperativeNames || []).map((name) => name.trim()).filter(Boolean)
  if (fromNames.length > 0) return uniqueNames(fromNames)

  const ids = booking.bookedContactIds || []
  if (!ids.length || !firm?.contacts?.length) return []
  const names: string[] = []
  for (const id of ids) {
    const contact = firm.contacts.find((row) => idsMatch(row.id, id))
    const name = contact?.name?.trim()
    if (name) names.push(name)
  }
  return uniqueNames(names)
}

/** "Firm · Person, Person" (the firm alone when nobody is named). */
export function formatSubcontractorBookingLabel(firmName: string, people: string[]): string {
  const firm = firmName.trim() || 'Sub contractor'
  if (people.length === 0) return firm
  return `${firm} · ${people.join(', ')}`
}

function parseIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim())
      continue
    }
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>
      const id =
        (typeof record.id === 'string' && record.id.trim()) || (typeof record.contactId === 'string' && record.contactId.trim()) || ''
      if (id) out.push(id)
    }
  }
  return out
}

function parseNameList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim())
      continue
    }
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>
      const name = typeof record.name === 'string' ? record.name.trim() : ''
      if (name) out.push(name)
    }
  }
  return uniqueNames(out)
}

function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of names) {
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}
