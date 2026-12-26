/**
 * Operative bookings: how a stored document is read, the one write shape,
 * what deleting a person or a job does to their bookings, and how a booking
 * whose job is gone is shown. Web and iOS both call these; neither keeps its
 * own status list, slot list, parser or delete rule.
 *
 * Reading accepts the legacy spellings web has always recovered and reports
 * each one in `repairs`, so Data Health can list rows that need re-saving.
 * Dates cross the bridge as milliseconds; each app converts its own Timestamp
 * type before calling and back after.
 */

import { dayKeyInZone, partsInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { formatClockMinutes, namedSlotKind, parseClockMinutes } from './engine'
import { calendarInstantMs } from './storedInstants'

export const BOOKING_STATUSES = ['Confirmed', 'Tentative', 'Cancelled', 'Completed'] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export const BOOKING_TIME_SLOTS = ['AM', 'PM', 'FULL DAY', 'Evening', 'Overtime', 'CUSTOM_HOURS'] as const
export type BookingTimeSlot = (typeof BOOKING_TIME_SLOTS)[number]

/** Shown wherever a booking's job no longer exists. */
export const ORPHAN_BOOKING_LABEL = 'Deleted job'

const STATUS_ALIASES: Record<string, BookingStatus> = {
  confirmed: 'Confirmed',
  tentative: 'Tentative',
  pending: 'Tentative',
  cancelled: 'Cancelled',
  canceled: 'Cancelled',
  completed: 'Completed',
}

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

export type BookingRepair =
  | 'status_alias'
  | 'slot_missing_full_day'
  | 'slot_alias'
  | 'operative_id_alias'
  | 'project_id_alias'
  | 'booked_by_missing'
  | 'date_not_timestamp'

/**
 * Early organisation setup wrote rows with this document id in jobs, clients and bookings. They are not
 * real records: no list shows them and no save writes them back.
 */
export const LEGACY_PLACEHOLDER_DOCUMENT_ID = 'INITIAL-PLACEHOLDER'

export function isLegacyPlaceholderDocumentId(id: string | null | undefined): boolean {
  return (id || '').trim().toUpperCase() === LEGACY_PLACEHOLDER_DOCUMENT_ID
}

export type BookingParseError =
  | 'legacy_placeholder'
  | 'missing_operative_id'
  | 'missing_project_id'
  | 'missing_date'
  | 'bad_status'
  | 'bad_time_slot'

export type CanonicalBooking = {
  id: string
  operativeId: string
  projectId: string
  dateMs: number
  timeSlot: BookingTimeSlot
  status: BookingStatus
  bookedBy: string
  /** Rulebook 1.138.0: the account (Auth uid) of who booked it; absent on older bookings. Never rewritten on an edit. */
  bookedByUserId?: string
  notes: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved: boolean
  otMultiplierOverride?: number
  bookingGroupId?: string
  createdAtMs?: number
  updatedAtMs?: number
  /** The collection the booking's job is stored in (1.11.0, `jobCollection`); absent on older bookings. */
  jobCollection?: BookingJobCollection
  /** Rulebook 1.98.0: the removed booking this one re-creates (Cancel changes / Cancel revision); absent otherwise. */
  restoredFrom?: string
  /** False for an id iOS cannot hold in a Swift UUID (for example a Firebase user id). */
  operativeIdIsUuid: boolean
  projectIdIsUuid: boolean
}

// MARK: - The job kind on a booking (1.11.0, owner decisions round 3)

/** `projects` or `smallWorks`: the collection a booking's job is stored in. */
export const BOOKING_JOB_COLLECTIONS = ['projects', 'smallWorks'] as const
export type BookingJobCollection = (typeof BOOKING_JOB_COLLECTIONS)[number]

/**
 * A stored or given job kind as `projects` | `smallWorks`, from any spelling either app uses (`projects`,
 * `project`, `smallWorks`, `small_work`, `small_works`, `smallworks`, `small-works`; any case). Null otherwise.
 */
export function normalizeBookingJobCollection(raw: unknown): BookingJobCollection | null {
  const value = String(raw ?? '').trim().toLowerCase().replace(/[\s_-]/g, '')
  if (value === 'projects' || value === 'project') return 'projects'
  if (value === 'smallworks' || value === 'smallwork') return 'smallWorks'
  return null
}

/**
 * The collection a job id belongs to, given the ids of the projects and small works the app has (any letter case):
 * `projects`, `smallWorks`, or null when it is in neither (or, ambiguously, in both). Used to fill `jobCollection` on
 * a booking write and by the backfill.
 */
export function jobCollectionForJobId(
  jobId: unknown,
  jobs: { projects?: ReadonlyArray<string> | null; smallWorks?: ReadonlyArray<string> | null } | null | undefined
): BookingJobCollection | null {
  const key = String(jobId ?? '').trim().toLowerCase()
  if (!key) return null
  const inProjects = (jobs?.projects || []).some((id) => String(id ?? '').trim().toLowerCase() === key)
  const inSmallWorks = (jobs?.smallWorks || []).some((id) => String(id ?? '').trim().toLowerCase() === key)
  if (inProjects === inSmallWorks) return null
  return inProjects ? 'projects' : 'smallWorks'
}

/**
 * `jobCollection` to write on a booking (rulebook §16, §17; 1.11.0): every labour, subcontractor and job-linked
 * manager site booking carries the collection its job is stored in, so the security rules can limit reads by kind
 * without reading the job. `jobCollection` given (or the kind of the job the app booked onto) wins; a manager site
 * booking falls back to its `locationType` (`project` → `projects`, `small_work` → `smallWorks`); a manager site
 * booking with no job (office, working from home, site survey, custom) never carries one. `{}` when unknown.
 */
export function bookingJobCollectionFields(input: {
  collection: 'bookings' | 'managerSiteBookings' | 'subcontractorBookings' | string
  jobCollection?: unknown
  locationType?: unknown
}): { jobCollection?: BookingJobCollection } {
  if (input?.collection === 'managerSiteBookings') {
    const type = String(input.locationType ?? '').trim()
    if (type !== 'project' && type !== 'small_work') return {}
    const kind = normalizeBookingJobCollection(input.jobCollection) ?? (type === 'project' ? 'projects' : 'smallWorks')
    return { jobCollection: kind }
  }
  const kind = normalizeBookingJobCollection(input?.jobCollection)
  return kind ? { jobCollection: kind } : {}
}

export type BookingParseResult =
  | { ok: true; booking: CanonicalBooking; repairs: BookingRepair[] }
  | { ok: false; errors: BookingParseError[] }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function isBookingUuid(value: unknown): boolean {
  return UUID_PATTERN.test(text(value))
}

/** Canonical status, or null. Exact spellings and the legacy aliases both read. */
export function normalizeBookingStatus(raw: unknown): BookingStatus | null {
  const value = text(raw)
  if (!value) return null
  if ((BOOKING_STATUSES as readonly string[]).includes(value)) return value as BookingStatus
  return STATUS_ALIASES[value.toLowerCase()] ?? null
}

/** Still on the job: Confirmed or Tentative. Cancelled, Completed and an unreadable status are not. */
export function isOpenBookingStatus(raw: unknown): boolean {
  const status = normalizeBookingStatus(raw)
  return status === 'Confirmed' || status === 'Tentative'
}

/** Canonical slot, or null. FULL_DAY, MORNING, AFTERNOON, CUSTOM and any case read. */
export function normalizeBookingTimeSlot(raw: unknown): BookingTimeSlot | null {
  const value = text(raw)
  if (!value) return null
  if ((BOOKING_TIME_SLOTS as readonly string[]).includes(value)) return value as BookingTimeSlot
  const compact = value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toUpperCase()
  if (compact === 'FULL DAY' || compact === 'FULLDAY') return 'FULL DAY'
  if (compact === 'CUSTOM' || compact === 'CUSTOM HOURS' || compact === 'CUSTOMHOURS') return 'CUSTOM_HOURS'
  if (compact === 'AM' || compact === 'MORNING') return 'AM'
  if (compact === 'PM' || compact === 'AFTERNOON') return 'PM'
  if (compact === 'EVENING') return 'Evening'
  if (compact === 'OVERTIME') return 'Overtime'
  return null
}

/**
 * Milliseconds from { seconds, nanoseconds }, { _seconds, _nanoseconds },
 * a millisecond number, or an ISO string. Null when none of those.
 */
export function bookingDateMs(raw: unknown): number | null {
  return calendarInstantMs(readBookingDateMs(raw))
}

function readBookingDateMs(raw: unknown): number | null {
  if (raw == null || raw === '') return null
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime()
  if (typeof raw === 'string') {
    const ms = Date.parse(raw.trim())
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof raw === 'object') {
    const row = raw as Record<string, unknown>
    const seconds = finiteNumber(row.seconds) ?? finiteNumber(row._seconds)
    if (seconds == null) return null
    const nanos = finiteNumber(row.nanoseconds) ?? finiteNumber(row._nanoseconds) ?? 0
    return seconds * 1000 + Math.floor(nanos / 1e6)
  }
  return null
}

function isTimestampShape(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false
  const row = raw as Record<string, unknown>
  return finiteNumber(row.seconds) != null || finiteNumber(row._seconds) != null
}

/**
 * "HH:mm" from "7:30", "07:30:00", "7:30 PM", or a stored instant (Timestamp
 * shape, Date or milliseconds) read in the organisation zone. Undefined when unreadable.
 */
export function bookingClock(raw: unknown, timeZone?: string | null): string | undefined {
  if (raw != null && typeof raw !== 'string') {
    const ms = bookingDateMs(raw)
    if (ms == null) return undefined
    const parts = partsInZone(new Date(ms), zoneOrLondon(timeZone))
    return formatClockMinutes(parts.h * 60 + parts.min)
  }
  const value = text(raw)
  if (!value) return undefined
  const ampm = value.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)$/i)
  if (ampm) {
    let hours = Number(ampm[1])
    const minutes = Number(ampm[2] || '0')
    const pm = ampm[3].toUpperCase() === 'PM'
    if (hours === 12) hours = pm ? 12 : 0
    else if (pm) hours += 12
    if (hours > 23 || minutes > 59) return undefined
    return formatClockMinutes(hours * 60 + minutes)
  }
  const withSeconds = value.match(/^(\d{1,2}:\d{2})(?::\d{2})?$/)
  const minutes = withSeconds ? parseClockMinutes(withSeconds[1]) : null
  return minutes == null ? undefined : formatClockMinutes(minutes)
}

/** Read one stored booking document. Never throws. */
export function parseBookingDocument(
  docId: string,
  data: Record<string, unknown> | null | undefined,
  options?: { timeZone?: string | null }
): BookingParseResult {
  if (isLegacyPlaceholderDocumentId(docId)) return { ok: false, errors: ['legacy_placeholder'] }
  const row = data && typeof data === 'object' ? data : {}
  const repairs: BookingRepair[] = []
  const errors: BookingParseError[] = []

  let operativeId = text(row.operativeId)
  if (!operativeId && text(row.operativeID)) {
    operativeId = text(row.operativeID)
    repairs.push('operative_id_alias')
  }
  let projectId = text(row.projectId)
  if (!projectId && text(row.projectID)) {
    projectId = text(row.projectID)
    repairs.push('project_id_alias')
  }
  const dateMs = bookingDateMs(row.date)
  if (dateMs != null && !isTimestampShape(row.date)) repairs.push('date_not_timestamp')

  const rawStatus = text(row.status)
  const status = normalizeBookingStatus(row.status)
  if (status && status !== rawStatus) repairs.push('status_alias')

  const rawSlot = text(row.timeSlot)
  let timeSlot = normalizeBookingTimeSlot(row.timeSlot)
  if (!rawSlot) {
    timeSlot = 'FULL DAY'
    repairs.push('slot_missing_full_day')
  } else if (timeSlot && timeSlot !== rawSlot) {
    repairs.push('slot_alias')
  }

  const bookedBy = text(row.bookedBy)
  if (!bookedBy) repairs.push('booked_by_missing')

  if (!operativeId) errors.push('missing_operative_id')
  if (!projectId) errors.push('missing_project_id')
  if (dateMs == null) errors.push('missing_date')
  if (!status) errors.push('bad_status')
  if (!timeSlot) errors.push('bad_time_slot')
  if (errors.length > 0 || dateMs == null || !status || !timeSlot) return { ok: false, errors }

  const booking: CanonicalBooking = {
    id: text(docId),
    operativeId,
    projectId,
    dateMs,
    timeSlot,
    status,
    bookedBy,
    notes: text(row.notes),
    isBreakRemoved: row.isBreakRemoved === true,
    operativeIdIsUuid: isBookingUuid(operativeId),
    projectIdIsUuid: isBookingUuid(projectId),
  }
  const workStartTime = bookingClock(row.workStartTime, options?.timeZone)
  const workEndTime = bookingClock(row.workEndTime, options?.timeZone)
  const otMultiplierOverride = finiteNumber(row.otMultiplierOverride)
  const bookingGroupId = text(row.bookingGroupId)
  const createdAtMs = bookingDateMs(row.createdAt)
  const updatedAtMs = bookingDateMs(row.updatedAt)
  if (workStartTime) booking.workStartTime = workStartTime
  if (workEndTime) booking.workEndTime = workEndTime
  if (otMultiplierOverride != null) booking.otMultiplierOverride = otMultiplierOverride
  if (bookingGroupId) booking.bookingGroupId = bookingGroupId
  if (createdAtMs != null) booking.createdAtMs = createdAtMs
  if (updatedAtMs != null) booking.updatedAtMs = updatedAtMs
  const jobCollection = normalizeBookingJobCollection(row.jobCollection)
  if (jobCollection) booking.jobCollection = jobCollection
  const restoredFrom = text(row.restoredFrom)
  if (restoredFrom) booking.restoredFrom = restoredFrom
  const bookedByUserId = text(row.bookedByUserId)
  if (bookedByUserId) booking.bookedByUserId = bookedByUserId
  return { ok: true, booking, repairs }
}

export type CanonicalBookingInput = {
  id: string
  operativeId: string
  projectId: string
  dateMs: number
  timeSlot: string
  status: string
  bookedBy: string
  /** Rulebook 1.138.0: the signed-in account id of who books it; stored only when given. */
  bookedByUserId?: string | null
  notes?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
  bookingGroupId?: string | null
  /** The job's collection (`projects` | `smallWorks`), 1.11.0 — written as `jobCollection`. */
  jobCollection?: string | null
  createdAtMs: number
  updatedAtMs: number
}

export type BookingWriteResult =
  | { ok: true; fields: Record<string, string | number | boolean> }
  | { ok: false; errors: Array<BookingParseError | 'missing_id' | 'missing_booked_by'> }

/**
 * The one stored shape. Canonical status and slot spellings, trimmed ids,
 * HH:mm clocks. `dateMs`, `createdAtMs` and `updatedAtMs` come back as
 * `date`, `createdAt` and `updatedAt` numbers; each app writes them as its
 * Timestamp type. Optional fields are left out when empty.
 */
export function bookingWriteFields(input: CanonicalBookingInput): BookingWriteResult {
  const errors: Array<BookingParseError | 'missing_id' | 'missing_booked_by'> = []
  const id = text(input.id)
  const operativeId = text(input.operativeId)
  const projectId = text(input.projectId)
  const bookedBy = text(input.bookedBy)
  const status = normalizeBookingStatus(input.status)
  const timeSlot = normalizeBookingTimeSlot(input.timeSlot)
  const dateMs = finiteNumber(input.dateMs)
  if (!id) errors.push('missing_id')
  if (!operativeId) errors.push('missing_operative_id')
  if (!projectId) errors.push('missing_project_id')
  if (dateMs == null) errors.push('missing_date')
  if (!timeSlot) errors.push('bad_time_slot')
  if (!bookedBy) errors.push('missing_booked_by')
  if (!status) errors.push('bad_status')
  if (errors.length > 0 || dateMs == null || !status || !timeSlot) return { ok: false, errors }
  const fields: Record<string, string | number | boolean> = {
    id,
    operativeId,
    projectId,
    date: dateMs,
    timeSlot,
    bookedBy,
    notes: text(input.notes),
    status,
    isBreakRemoved: input.isBreakRemoved === true,
    createdAt: finiteNumber(input.createdAtMs) ?? dateMs,
    updatedAt: finiteNumber(input.updatedAtMs) ?? dateMs,
  }
  const workStartTime = bookingClock(input.workStartTime)
  const workEndTime = bookingClock(input.workEndTime)
  const otMultiplierOverride = finiteNumber(input.otMultiplierOverride)
  const bookingGroupId = text(input.bookingGroupId)
  if (workStartTime) fields.workStartTime = workStartTime
  if (workEndTime) fields.workEndTime = workEndTime
  if (otMultiplierOverride != null) fields.otMultiplierOverride = otMultiplierOverride
  if (bookingGroupId) fields.bookingGroupId = bookingGroupId
  const bookedByUserId = text(input.bookedByUserId)
  if (bookedByUserId) fields.bookedByUserId = bookedByUserId
  Object.assign(fields, bookingJobCollectionFields({ collection: 'bookings', jobCollection: input.jobCollection }))
  return { ok: true, fields }
}

function todayKey(nowIso: string, timeZone?: string | null): string {
  const zone = zoneOrLondon(timeZone)
  const now = new Date(nowIso)
  return dayKeyInZone(Number.isNaN(now.getTime()) ? new Date() : now, zone)
}

function onOrAfterToday(dateMs: number, today: string, timeZone?: string | null): boolean {
  if (!Number.isFinite(dateMs)) return false
  return dayKeyInZone(new Date(dateMs), zoneOrLondon(timeZone)) >= today
}

/**
 * Bookings to remove when a person is deleted: those on any of the person's
 * ids (user id and operative ids) dated today or later in the organisation
 * zone. Past bookings stay as history. Names are never matched.
 * Deactivating a person removes nothing.
 */
export function bookingsToRemoveOnOperativeDelete(input: {
  bookings: ReadonlyArray<{ id: string; operativeId: string; dateMs: number }>
  operativeIds: readonly string[]
  nowIso: string
  timeZone?: string | null
  /**
   * 1.31.0 (owner decision): a manager with the Operatives permission deletes only bookings dated AFTER today in the
   * organisation zone (`operativesManagerMayDeleteBooking`); today's and past bookings stay as they are.
   */
  futureOnly?: boolean | null
}): string[] {
  const ids = new Set(input.operativeIds.map((id) => text(id).toUpperCase()).filter(Boolean))
  if (ids.size === 0) return []
  const today = todayKey(input.nowIso, input.timeZone)
  return input.bookings
    .filter(
      (row) =>
        ids.has(text(row.operativeId).toUpperCase()) &&
        onOrAfterToday(row.dateMs, today, input.timeZone) &&
        (input.futureOnly !== true || dayKeyInZone(new Date(row.dateMs), zoneOrLondon(input.timeZone)) > today)
    )
    .map((row) => row.id)
}

/**
 * Rulebook 1.31.0 §2, §11 (owner decision): whether a manager with the Operatives permission may delete a labour
 * booking (with its tombstone) — only when the booking's day is after today in the organisation zone AND its
 * `operativeId` names no users document (a deleted or catalogue operative). Today's and past bookings stay as history;
 * 1.33.0: there is no cancel, and only an admin or the job's manager deletes them (`canDeleteBooking`). Admins are
 * unchanged.
 * The security rules hold the same: the booking's `date` (organisation-zone midnight) is after the request time.
 */
export function operativesManagerMayDeleteBooking(input: {
  dateMs: number | null | undefined
  nowIso: string
  timeZone?: string | null
  operativeHasAccount: boolean
}): boolean {
  if (input?.operativeHasAccount !== false) return false
  const dateMs = input.dateMs
  if (typeof dateMs !== 'number' || !Number.isFinite(dateMs)) return false
  const zone = zoneOrLondon(input.timeZone)
  return dayKeyInZone(new Date(dateMs), zone) > todayKey(input.nowIso, input.timeZone)
}

/**
 * Bookings to remove when a job is deleted: that job's bookings dated today
 * or later. Past bookings stay and show as ORPHAN_BOOKING_LABEL.
 */
export function bookingsToRemoveOnProjectDelete(input: {
  bookings: ReadonlyArray<{ id: string; projectId: string; dateMs: number }>
  projectId: string
  nowIso: string
  timeZone?: string | null
}): string[] {
  const projectId = text(input.projectId).toUpperCase()
  if (!projectId) return []
  const today = todayKey(input.nowIso, input.timeZone)
  return input.bookings
    .filter((row) => text(row.projectId).toUpperCase() === projectId && onOrAfterToday(row.dateMs, today, input.timeZone))
    .map((row) => row.id)
}

/** A booking row of any kind, as `jobDeleteBookingRemovals` reads it. */
export type JobDeleteBookingRow = {
  id: string
  /** `bookings` / `subcontractorBookings`: the job id. */
  projectId?: string | null
  /** `managerSiteBookings`: `locationType` `project` / `small_work` and the job id in `locationId`. */
  locationType?: string | null
  locationId?: string | null
  dateMs: number
}

/**
 * Everything a job delete removes (1.10.0, §2): that job's labour bookings, subcontractor bookings and manager site
 * bookings at the job (`locationType` `project` / `small_work`, `locationId` the job) dated today or later in the
 * organisation zone. Ids compare without case and are returned as stored. Past rows stay (ORPHAN_BOOKING_LABEL). Each
 * removal writes its tombstone (`bookingTombstoneWriteFields`) in the same batch.
 */
export function jobDeleteBookingRemovals(input: {
  projectId: string
  bookings?: ReadonlyArray<JobDeleteBookingRow> | null
  subcontractorBookings?: ReadonlyArray<JobDeleteBookingRow> | null
  managerSiteBookings?: ReadonlyArray<JobDeleteBookingRow> | null
  nowIso: string
  timeZone?: string | null
}): { bookings: string[]; subcontractorBookings: string[]; managerSiteBookings: string[] } {
  const job = text(input.projectId).toLowerCase()
  const empty = { bookings: [], subcontractorBookings: [], managerSiteBookings: [] }
  if (!job) return empty
  const today = todayKey(input.nowIso, input.timeZone)
  const upcoming = (row: JobDeleteBookingRow) =>
    Number.isFinite(row?.dateMs) && onOrAfterToday(row.dateMs, today, input.timeZone)
  const byProject = (rows: ReadonlyArray<JobDeleteBookingRow> | null | undefined) =>
    (rows || [])
      .filter((row) => row && text(row.id) && text(row.projectId).toLowerCase() === job && upcoming(row))
      .map((row) => text(row.id))
  return {
    bookings: byProject(input.bookings),
    subcontractorBookings: byProject(input.subcontractorBookings),
    managerSiteBookings: (input.managerSiteBookings || [])
      .filter(
        (row) =>
          row &&
          text(row.id) &&
          (text(row.locationType) === 'project' || text(row.locationType) === 'small_work') &&
          text(row.locationId).toLowerCase() === job &&
          upcoming(row)
      )
      .map((row) => text(row.id)),
  }
}

/** 'deleted_job' when the booking's job is not in the live projects and small works. */
export function bookingJobState(
  projectId: string,
  liveProjectIds: ReadonlySet<string> | readonly string[]
): 'live' | 'deleted_job' {
  const id = text(projectId).toUpperCase()
  if (!id) return 'deleted_job'
  const ids = Array.isArray(liveProjectIds) ? liveProjectIds : Array.from(liveProjectIds as ReadonlySet<string>)
  return ids.some((row) => text(row).toUpperCase() === id) ? 'live' : 'deleted_job'
}

/** Job name to show for a booking: the live name, or ORPHAN_BOOKING_LABEL. */
export function bookingJobLabel(projectName: string | null | undefined): string {
  return text(projectName) || ORPHAN_BOOKING_LABEL
}

export type BookingHealthKind = 'refused' | 'repaired' | 'missing_operative' | 'missing_job' | 'ios_cannot_read'

export type BookingHealthRow = { id: string; kind: BookingHealthKind; detail: string }

/**
 * Admin Data Health: every booking document the parser refuses or repairs,
 * every booking whose person or job no longer exists, and every id iOS
 * cannot hold. One row per problem.
 */
export function bookingHealthRows(input: {
  docs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
  operativeIds: readonly string[]
  userIds: readonly string[]
  projectIds: readonly string[]
}): BookingHealthRow[] {
  const people = new Set([...input.operativeIds, ...input.userIds].map((id) => text(id).toUpperCase()).filter(Boolean))
  const jobs = new Set(input.projectIds.map((id) => text(id).toUpperCase()).filter(Boolean))
  const rows: BookingHealthRow[] = []
  for (const doc of input.docs) {
    const parsed = parseBookingDocument(doc.id, doc.data)
    if (!parsed.ok) {
      rows.push({ id: doc.id, kind: 'refused', detail: parsed.errors.join(', ') })
      continue
    }
    const booking = parsed.booking
    if (parsed.repairs.length > 0) rows.push({ id: doc.id, kind: 'repaired', detail: parsed.repairs.join(', ') })
    if (!people.has(booking.operativeId.toUpperCase())) {
      rows.push({ id: doc.id, kind: 'missing_operative', detail: booking.operativeId })
    }
    if (!jobs.has(booking.projectId.toUpperCase())) {
      rows.push({ id: doc.id, kind: 'missing_job', detail: booking.projectId })
    }
    if (!booking.operativeIdIsUuid || !booking.projectIdIsUuid) {
      rows.push({
        id: doc.id,
        kind: 'ios_cannot_read',
        detail: !booking.operativeIdIsUuid ? `operativeId ${booking.operativeId}` : `projectId ${booking.projectId}`,
      })
    }
  }
  return rows
}

// --- Manager site bookings -------------------------------------------------

export const MANAGER_TIME_SLOTS = ['AM', 'PM', 'FULL_DAY', 'CUSTOM_HOURS'] as const
export type ManagerBookingTimeSlot = (typeof MANAGER_TIME_SLOTS)[number]

export const MANAGER_LOCATION_TYPES = [
  'project',
  'small_work',
  'office',
  'working_from_home',
  'site_survey',
  'custom',
] as const
export type ManagerBookingLocationType = (typeof MANAGER_LOCATION_TYPES)[number]

/** `FULL_DAY`, `AM`, `PM` or `CUSTOM_HOURS` from any stored spelling; null when it is not a manager slot. */
export function normalizeManagerBookingTimeSlot(raw: unknown): ManagerBookingTimeSlot | null {
  const value = text(raw)
  if (!value) return null
  if ((MANAGER_TIME_SLOTS as readonly string[]).includes(value)) return value as ManagerBookingTimeSlot
  switch (namedSlotKind(value)) {
    case 'FULL_DAY':
      return 'FULL_DAY'
    case 'AM':
      return 'AM'
    case 'PM':
      return 'PM'
    case 'CUSTOM':
      return 'CUSTOM_HOURS'
    default:
      return null
  }
}

export type CanonicalManagerSiteBooking = {
  id: string
  userId: string
  dateMs: number
  timeSlot: ManagerBookingTimeSlot
  locationType: ManagerBookingLocationType
  locationId?: string
  customLocationName?: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved: boolean
  /** 1.29.0: the booking's own overtime rate (1–3; missing = the organisation's), as on labour bookings. */
  otMultiplierOverride?: number
  bookingGroupId?: string
  /** 1.11.0: the job's collection for a job-linked booking (stored `jobCollection`, else from `locationType`). */
  jobCollection?: BookingJobCollection
  createdAtMs?: number
  updatedAtMs?: number
  /** Rulebook 1.98.0: the removed booking this one re-creates (Cancel changes / Cancel revision); absent otherwise. */
  restoredFrom?: string
  /** Rulebook 1.138.0: the account (Auth uid) of who booked it; absent on older bookings. Never rewritten on an edit. */
  bookedByUserId?: string
}

export type ManagerSiteBookingParseResult =
  | { ok: true; booking: CanonicalManagerSiteBooking; repairs: string[] }
  | { ok: false; errors: string[] }

/**
 * Reads `organizations/{orgId}/managerSiteBookings/{id}`. userId, a readable date and a manager
 * slot are required. A missing or unknown locationType is read as `project` (reported in repairs),
 * so web and iOS keep the same rows.
 */
export function parseManagerSiteBookingDocument(
  docId: string,
  data: Record<string, unknown> | null | undefined,
  options?: { timeZone?: string | null }
): ManagerSiteBookingParseResult {
  if (isLegacyPlaceholderDocumentId(docId)) return { ok: false, errors: ['legacy_placeholder'] }
  const row = data && typeof data === 'object' ? data : {}
  const errors: string[] = []
  const repairs: string[] = []
  const userId = text(row.userId)
  const dateMs = bookingDateMs(row.date)
  if (dateMs != null && !isTimestampShape(row.date)) repairs.push('date_not_timestamp')
  const timeSlot = normalizeManagerBookingTimeSlot(row.timeSlot)
  if (timeSlot && timeSlot !== text(row.timeSlot)) repairs.push('slot_alias')
  if (!userId) errors.push('missing_user_id')
  if (dateMs == null) errors.push('missing_date')
  if (!timeSlot) errors.push('bad_time_slot')
  if (errors.length > 0 || dateMs == null || !timeSlot) return { ok: false, errors }

  const rawLocation = text(row.locationType)
  let locationType: ManagerBookingLocationType = 'project'
  if ((MANAGER_LOCATION_TYPES as readonly string[]).includes(rawLocation)) {
    locationType = rawLocation as ManagerBookingLocationType
  } else {
    repairs.push(rawLocation ? 'location_type_unknown' : 'location_type_missing')
  }

  const booking: CanonicalManagerSiteBooking = {
    id: text(docId),
    userId,
    dateMs,
    timeSlot,
    locationType,
    isBreakRemoved: row.isBreakRemoved === true,
  }
  const locationId = text(row.locationId)
  const customLocationName = text(row.customLocationName)
  const workStartTime = bookingClock(row.workStartTime, options?.timeZone)
  const workEndTime = bookingClock(row.workEndTime, options?.timeZone)
  const bookingGroupId = text(row.bookingGroupId)
  const createdAtMs = bookingDateMs(row.createdAt)
  const updatedAtMs = bookingDateMs(row.updatedAt)
  const otMultiplierOverride = finiteNumber(row.otMultiplierOverride)
  if (otMultiplierOverride != null) booking.otMultiplierOverride = otMultiplierOverride
  if (locationId) booking.locationId = locationId
  if (customLocationName) booking.customLocationName = customLocationName
  if (workStartTime) booking.workStartTime = workStartTime
  if (workEndTime) booking.workEndTime = workEndTime
  if (bookingGroupId) booking.bookingGroupId = bookingGroupId
  if (createdAtMs != null) booking.createdAtMs = createdAtMs
  if (updatedAtMs != null) booking.updatedAtMs = updatedAtMs
  const kind = bookingJobCollectionFields({ collection: 'managerSiteBookings', jobCollection: row.jobCollection, locationType })
  if (kind.jobCollection) booking.jobCollection = kind.jobCollection
  const restoredFrom = text(row.restoredFrom)
  if (restoredFrom) booking.restoredFrom = restoredFrom
  const bookedByUserId = text(row.bookedByUserId)
  if (bookedByUserId) booking.bookedByUserId = bookedByUserId
  return { ok: true, booking, repairs }
}
