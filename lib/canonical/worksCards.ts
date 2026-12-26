/**
 * Job list cards (rulebook §21, 1.122.0; P19 Part A): what a Projects or Small works card shows — the progress ring,
 * the days chip, the job type chip and its colour, the manager line — and what the list search matches. Moved from
 * web (`lib/projects/workStatus.ts`, `lib/projects/programmeDates.ts`, `lib/projects/assignedManagers.ts`,
 * `visibleJobTypeLabel`) unchanged, so web shows exactly what it showed; iOS (`WorksListProgress`,
 * `WorksDashboardDeadline`, `WorksDashboardJobTypeStyle`, `WorksDashboardCard.managerDisplayName`,
 * `ProjectsView.searchFilteredProjects`) calls the same functions through `CanonicalBusinessEngine`.
 *
 * Plain data only: a job is the object `parseJobDocument` returns (or web's `Project`); days come from
 * `jobDayKeys` / `jobWorkStatus` on the organisation-zone day, never the device's. An empty or missing `timeZone` falls
 * back to Europe/London (`zoneOrLondon`, as every §21 list rule does); web always passes the organisation zone, and iOS
 * passes `OrganizationRulebookContext.timeZoneIdentifier`. No `Intl`, no `toLocale*`: every text is fixed English.
 */

import { idsMatch, normalizeRecordId } from './dailyOverviewPeople'
import { calendarDaysBetween } from './dueDates'
import { jobManagerAssignmentsFor, type JobManagerAssignment, type JobManagerRosterPerson } from './jobManagers'
import { canonicalJobTypeName, stringFromJobTypeField } from './operationsDocuments'
import { stableManagerId } from './staffAccess'
import type { WorkStatusOnDay } from './scheduleSources'
import { jobDayKeys, jobWorkStatus, worksTodayKey, type WorksListJob } from './worksLists'

// MARK: - Progress ring

/**
 * The card's progress percent, 0–100 (web `timelineProgressPercent`, 1.122.0): a completed or inactive job
 * (`jobWorkStatus`) is 100. Otherwise organisation calendar days: the start day is 0 and the end day (and after) 100,
 * in between `round(elapsed / span × 100)` with whole days elapsed since the start day over whole days from start to
 * end (halves round up). A one-day job (or an end before its start) is 100 from its start day, 0 before. A job
 * without a start or end day is 0.
 */
export function worksCardProgress(job: WorksListJob | null | undefined, now: unknown, timeZone: string): number {
  const status = jobWorkStatus(job, now, timeZone)
  if (status === 'completed' || status === 'inactive') return 100
  const { startDayKey, endDayKey } = jobDayKeys(job, timeZone)
  if (!startDayKey || !endDayKey) return 0
  const elapsed = calendarDaysBetween(startDayKey, worksTodayKey(now, timeZone))
  const span = calendarDaysBetween(startDayKey, endDayKey)
  if (span <= 0) return elapsed >= 0 ? 100 : 0
  if (elapsed <= 0) return 0
  if (elapsed >= span) return 100
  return Math.round((elapsed / span) * 100)
}

// MARK: - Days chip

/**
 * `overdue` is never returned: a live job past its end day is Completed (`jobWorkStatus`), as web has always shown it
 * (owner decision 8 Dec, P19 Q2). It stays in the type so an app's switch over the kinds stays complete.
 */
export type WorksCardDeadlineKind = 'completed' | 'inactive' | 'remaining' | 'overdue' | 'none'
/** `ok` more than 14 days left; `soon` 14 or fewer (today included); `over` overdue; `done` completed, inactive, none. */
export type WorksCardDeadlineTone = 'ok' | 'soon' | 'over' | 'done'
export type WorksCardDeadline = { kind: WorksCardDeadlineKind; days: number; label: string; tone: WorksCardDeadlineTone }

/** Up to this many days left is `soon` (iOS amber). */
export const WORKS_CARD_SOON_DAYS = 14

/**
 * The card's days chip (web `daysLeftCaption`, 1.122.0), on the organisation-zone day: inactive → "Inactive";
 * completed (`jobWorkStatus`), or an end day already past → "Completed"; the end day today → "Ends today" (`remaining`,
 * 0 days); else "1 day left" / "N days left". No end day → `none` with an empty label (nothing shown). `days` is the
 * whole days left (0 unless `remaining`).
 */
export function worksCardDeadline(job: WorksListJob | null | undefined, now: unknown, timeZone: string): WorksCardDeadline {
  const status = jobWorkStatus(job, now, timeZone)
  if (status === 'inactive') return { kind: 'inactive', days: 0, label: 'Inactive', tone: 'done' }
  if (status === 'completed') return { kind: 'completed', days: 0, label: 'Completed', tone: 'done' }
  const { endDayKey } = jobDayKeys(job, timeZone)
  if (!endDayKey) return { kind: 'none', days: 0, label: '', tone: 'done' }
  const days = calendarDaysBetween(worksTodayKey(now, timeZone), endDayKey)
  if (days < 0) return { kind: 'completed', days: 0, label: 'Completed', tone: 'done' }
  const label = days === 0 ? 'Ends today' : days === 1 ? '1 day left' : `${days} days left`
  return { kind: 'remaining', days, label, tone: days > WORKS_CARD_SOON_DAYS ? 'ok' : 'soon' }
}

// MARK: - Job type chip

/** The chip colour, by name of the iOS palette (`WorksDashboardPalette`). Web maps it to its own tokens. */
export type JobTypeSwatch = 'proj' | 'blue' | 'teal' | 'amber' | 'violet' | 'sw' | 'slate'
export type JobTypeDisplay = { label: string; swatch: JobTypeSwatch }

const SWATCH_BY_NAME: Readonly<Record<string, JobTypeSwatch>> = {
  'CAT A': 'proj',
  'CAT B': 'blue',
  'DE CARBONISATION': 'teal',
  DECARBONISATION: 'teal',
  MAINTENANCE: 'amber',
  'NEW BUILD': 'violet',
  'SMALL WORKS': 'sw',
}

/** The colour of a type label: upper case, `-` and `_` as spaces, runs of space as one (iOS `normalized`); else slate. */
export function jobTypeSwatch(label: unknown): JobTypeSwatch {
  const key = (typeof label === 'string' ? label : '')
    .toUpperCase()
    .replace(/[-_]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
  return SWATCH_BY_NAME[key] ?? 'slate'
}

/**
 * The card's job type (web `visibleJobTypeLabel`, 1.122.0) and its colour. `customJobType` when set: a name with no
 * space or hyphen that is an enum spelling (`cat_b`, `smallWorks`) reads as the stored name (`canonicalJobTypeName`),
 * any other name exactly as typed (trimmed). Otherwise the stored `jobType` through `canonicalJobTypeName` (an unknown
 * word is shown as stored, never as CAT A); '' when neither. The collection is not read (a small works document stored
 * as `CAT A` shows CAT A). Case is kept; an app may show it in capitals as styling.
 */
export function jobTypeDisplay(job: { jobType?: unknown; customJobType?: unknown } | null | undefined): JobTypeDisplay {
  const custom = stringFromJobTypeField(job?.customJobType)
  let label: string
  if (custom) label = /[\s-]/.test(custom) ? custom : canonicalJobTypeName(custom)
  else {
    const stored = stringFromJobTypeField(job?.jobType)
    label = stored ? canonicalJobTypeName(stored) : ''
  }
  return { label, swatch: jobTypeSwatch(label) }
}

// MARK: - Manager line

/** A `managers` catalogue row as the card reads it. */
export type JobManagerCardCatalogueRow = {
  id: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  isActive?: boolean | null
  organizationId?: string | null
}

/** A users document as the card reads it. */
export type JobManagerCardAccount = {
  id: string
  firstName?: string | null
  surname?: string | null
  email?: string | null
  isActive?: boolean | null
  passwordSet?: boolean | null
  status?: string | null
  organizationId?: string | null
  isSuperAdmin?: boolean | null
  role?: string | null
  permissions?: { manager?: boolean | null; adminAccess?: boolean | null; operativeMode?: boolean | null } | null
}

/**
 * Who the card can name: the organisation's `managers` catalogue, its users documents (every document, not the email
 * fold) and the open organisation's id (a users document of another organisation is not read).
 */
export type JobManagerRoster = {
  managers?: ReadonlyArray<JobManagerCardCatalogueRow> | null
  users?: ReadonlyArray<JobManagerCardAccount> | null
  organizationId?: string | null
}

/** The managers a card or the job workspace reads. `manager.name` (web) or `managerName` (`parseJobDocument`). */
export type JobManagerCardJob = {
  managerId?: string | null
  managerIds?: ReadonlyArray<string> | null
  manager?: { name?: string | null } | null
  managerName?: string | null
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function bareId(id: string): string {
  return id.toLowerCase().startsWith('user:') ? id.slice('user:'.length) : id
}

/** Two stored manager ids name the same row: `idsMatch` (case, a UUID without dashes), with or without `user:`. */
export function managerIdsMatch(left: unknown, right: unknown): boolean {
  const a = clean(left)
  const b = clean(right)
  if (!a || !b) return false
  return idsMatch(a, b) || idsMatch(bareId(a), bareId(b))
}

function sameOrganisation(user: JobManagerCardAccount, organizationId: string): boolean {
  if (!organizationId || !clean(user.organizationId)) return true
  return user.organizationId === organizationId
}

/** What the manager rules read of a roster, worked out once for every job. */
type ReadRoster = {
  /** The first loaded row a stored manager id names: `managerIdsMatch`, or that of the row's iOS `stableManagerId`. */
  rowOf: (id: string) => string | undefined
  managers: Map<string, JobManagerCardCatalogueRow>
  usersLoaded: boolean
  assignments: (job: JobManagerCardJob | null | undefined) => JobManagerAssignment[]
}

/** The keys two ids share exactly when `managerIdsMatch` says they name one row. */
function matchKeys(id: string): string[] {
  const whole = normalizeRecordId(id)
  const bare = normalizeRecordId(bareId(id))
  return [...(whole ? [`whole ${whole}`] : []), ...(bare ? [`bare ${bare}`] : [])]
}

function readRoster(roster: JobManagerRoster | null | undefined): ReadRoster {
  const managers = (roster?.managers || []).filter((row) => row && clean(row.id))
  const users = (roster?.users || []).filter((row) => row && clean(row.id))
  const organizationId = clean(roster?.organizationId)
  const known = [...managers.map((row) => row.id), ...users.map((row) => row.id)]
  let placeByKey: Map<string, number> | null = null
  const rowOf = (id: string) => {
    if (!placeByKey) {
      placeByKey = new Map()
      for (const [place, rowId] of known.entries()) {
        for (const key of [...matchKeys(clean(rowId)), ...matchKeys(stableManagerId(rowId))]) if (!placeByKey.has(key)) placeByKey.set(key, place)
      }
    }
    const places = matchKeys(id).flatMap((key) => placeByKey!.get(key) ?? [])
    return places.length > 0 ? known[Math.min(...places)] : undefined
  }
  let assignmentsOf: ReturnType<typeof jobManagerAssignmentsFor> | null = null
  const assignments = (job: JobManagerCardJob | null | undefined): JobManagerAssignment[] => {
    const original = new Map<string, string>()
    const normalise = (id: string) => {
      const bare = clean(id)
      const next = rowOf(bare) || bare
      if (!original.has(next)) original.set(next, id)
      return next
    }
    const ids = [...(job?.managerIds || [])].map(normalise)
    const primary = job?.managerId ? normalise(job.managerId) : null
    assignmentsOf ??= jobManagerAssignmentsFor(
      users
        .filter((user) => sameOrganisation(user, organizationId))
        .map((user): JobManagerRosterPerson => ({
          id: user.id,
          email: user.email ?? '',
          firstName: user.firstName ?? '',
          surname: user.surname ?? '',
          isActive: user.isActive ?? undefined,
          passwordSet: user.passwordSet ?? undefined,
          status: user.status ?? null,
          role: user.role ?? null,
          isSuperAdmin: user.isSuperAdmin ?? null,
          permissions: (user.permissions ?? null) as Record<string, unknown> | null,
        })),
      managers.map((row) => ({
        id: row.id,
        email: row.email ?? '',
        firstName: row.firstName ?? '',
        lastName: row.lastName ?? '',
        isActive: row.isActive ?? undefined,
      }))
    )
    return assignmentsOf({ managerIds: ids, managerId: primary }).map((row) => ({
      ...row,
      storedId: original.get(row.storedId) ?? row.storedId,
    }))
  }
  const managersById = new Map<string, JobManagerCardCatalogueRow>()
  for (const row of managers) if (!managersById.has(row.id)) managersById.set(row.id, row)
  return { rowOf, managers: managersById, usersLoaded: (roster?.users || []).length > 0, assignments }
}

/**
 * Each manager stored on the job (`managerIds`, then `managerId`) as it reads now (`jobManagerAssignments`), with ids
 * matched loosely to the loaded rows first (`managerIdsMatch`, or a catalogue row's iOS `stableManagerId`) and the
 * stored id given back. Users documents of another organisation are left out.
 */
export function jobManagerAssignmentsOnRoster(job: JobManagerCardJob | null | undefined, roster: JobManagerRoster | null | undefined): JobManagerAssignment[] {
  return readRoster(roster).assignments(job)
}

const PLACEHOLDER_MANAGER_NAMES = new Set(['custom', 'project manager', 'n/a', 'na', 'none', 'other'])

/**
 * Every manager the card and the job workspace name (web `assignedManagerNames`, 1.122.0), in assignment order, once
 * each (a name compared without case): the stored ids (`managerIds`, with `managerId` first when the list lacks it).
 * Users documents not loaded: each catalogue row named as stored. Loaded: only current managers
 * (`jobManagerAssignments`); a former manager (operative now, inactive, invite not accepted, deleted) is never named;
 * a catalogue row with no users document is named as stored. When nobody is named and no former manager was left
 * out, the stored manager name (`manager.name`, else `managerName`). Placeholders ("Custom", "Project Manager", "N/A",
 * "None", "Other") are never a name.
 */
export function jobManagerDisplayNames(job: JobManagerCardJob | null | undefined, roster: JobManagerRoster | null | undefined): string[] {
  return managerNamesOn(job, readRoster(roster))
}

function managerNamesOn(job: JobManagerCardJob | null | undefined, roster: ReadRoster): string[] {
  const ids: string[] = []
  for (const id of job?.managerIds || []) {
    const value = clean(id)
    if (value && !ids.some((existing) => managerIdsMatch(existing, value))) ids.push(value)
  }
  const primary = clean(job?.managerId)
  if (primary && !ids.some((existing) => managerIdsMatch(existing, primary))) ids.unshift(primary)

  const names: string[] = []
  const seen = new Set<string>()
  const push = (name: unknown) => {
    const value = clean(name)
    const key = value.toLowerCase()
    if (!value || PLACEHOLDER_MANAGER_NAMES.has(key) || seen.has(key)) return
    seen.add(key)
    names.push(value)
  }

  let hidFormer = false
  if (!roster.usersLoaded) {
    for (const id of ids) {
      const row = roster.managers.get(roster.rowOf(id) ?? '')
      if (row) push(`${clean(row.firstName)} ${clean(row.lastName)}`.trim() || clean(row.email))
    }
  } else {
    for (const assignment of roster.assignments({ managerIds: ids })) {
      if (assignment.state === 'former' && assignment.reason === 'no_account') {
        push(assignment.name)
        continue
      }
      if (assignment.state === 'former') {
        hidFormer = true
        continue
      }
      if (assignment.state === 'current') push(assignment.candidate?.name || assignment.name)
    }
  }

  if (names.length === 0 && !hidFormer) push(clean(job?.manager?.name) || clean(job?.managerName))
  return names
}

/** The card's manager line: `jobManagerDisplayNames` joined with ", ", or '' when nobody is named (web shows "—"). */
export function jobManagerDisplayName(job: JobManagerCardJob | null | undefined, roster: JobManagerRoster | null | undefined): string {
  return jobManagerDisplayNames(job, roster).join(', ')
}

// MARK: - A whole list

export type WorksCard = {
  /** `jobWorkStatus`. */
  status: WorkStatusOnDay
  /** `worksCardProgress`. */
  progress: number
  /** `worksCardDeadline`. */
  deadline: WorksCardDeadline
  /** `jobTypeDisplay`. */
  type: JobTypeDisplay
  /** `jobManagerDisplayName`. */
  managerName: string
}

/**
 * Every card of a list in one go, in the order of `jobs`: exactly what `jobWorkStatus`, `worksCardProgress`,
 * `worksCardDeadline`, `jobTypeDisplay` and `jobManagerDisplayName` answer for each job. The people and the day are read
 * once, not once per job, so a long list is quick.
 */
export function worksCards(input: {
  jobs: ReadonlyArray<(WorksListJob & JobManagerCardJob & { jobType?: unknown; customJobType?: unknown }) | null | undefined> | null | undefined
  roster: JobManagerRoster | null | undefined
  /** As `worksTodayKey`: epoch ms, an ISO string or a day key. */
  now: unknown
  timeZone: string
}): WorksCard[] {
  const { timeZone } = input
  const roster = readRoster(input.roster)
  const today = worksTodayKey(input.now, timeZone)
  return (input.jobs || []).map((job) => {
    const days = { isLive: job?.isLive ?? null, ...jobDayKeys(job, timeZone) } as WorksListJob
    return {
      status: jobWorkStatus(days, today, timeZone),
      progress: worksCardProgress(days, today, timeZone),
      deadline: worksCardDeadline(days, today, timeZone),
      type: jobTypeDisplay(job),
      managerName: managerNamesOn(job, roster).join(', '),
    }
  })
}

// MARK: - Search

/** A job as the list search reads it. */
export type WorksListSearchJob = {
  jobNumber?: string | null
  siteName?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  townCity?: string | null
  postcode?: string | null
  siteAddress?: string | null
  client?: { name?: string | null } | null
}

function lower(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

/**
 * The jobs a Projects or Small works list search keeps, in order (web `searchWorks`, 1.122.0): the query trimmed and
 * in lower case (an empty query keeps every job) is found inside the job number, the site name, the address (address
 * line 1, line 2, town, postcode and the stored one-line `siteAddress`, the non-empty ones joined by single spaces) or
 * the client's name, each in lower case. Accents count ("cafe" does not find "Café"); a map pin's coordinates are not
 * searched.
 */
export function worksListSearch<T extends WorksListSearchJob>(jobs: ReadonlyArray<T> | null | undefined, query: unknown): T[] {
  const list = [...(jobs || [])].filter(Boolean)
  const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (!q) return list
  return list.filter((job) => {
    const address = [job.addressLine1, job.addressLine2, job.townCity, job.postcode, job.siteAddress]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return (
      lower(job.jobNumber).includes(q) ||
      lower(job.siteName).includes(q) ||
      address.includes(q) ||
      lower(job.client?.name).includes(q)
    )
  })
}
