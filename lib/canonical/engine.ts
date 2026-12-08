/**
 * Canonical business rules shared by the web app and the iOS bundle.
 *
 * This module has no React, Firebase, or browser dependencies.
 * `scripts/build-canonical-bundle.mjs` compiles it to the JavaScript file
 * the iOS app evaluates. Do not add a second copy of these rules in a screen,
 * a store, or a Swift type.
 */

import {
  LONDON_TIME_ZONE,
  addDaysInZone,
  dateFromDayKeyInZone,
  dayKeyInZone,
  dayOfMonthInZone,
  daysInZoneMonth,
  isoWeekdayInZone,
  midnightInZone,
  partsInZone,
} from '../orgTime/zoneTime'

export const CANONICAL_TIME_ZONE = LONDON_TIME_ZONE

export const CANONICAL_HALF_MONTH_RANGES: ReadonlyArray<{ startDay: number; endDay: number }> = [
  { startDay: 1, endDay: 15 },
  { startDay: 16, endDay: 31 },
]

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const

export type ClashLookaheadMode = 'numberOfDays' | 'endOfInvoicingPeriod' | 'endOfWorkingWeek'
export type PaymentRunMode = 'date_ranges' | 'recurring_timeframe'

export type PaymentRunRange = {
  startDay: number
  endDay: number
}

/**
 * One payment-run row as stored or passed in.
 * Web writes `startDay`/`endDay`. iOS historically wrote `startDate`/`endDate`.
 * Dual-write keeps both pairs equal. A leftover web 1–16 must not override an
 * iOS-saved 1–15: when both pairs are valid and disagree, the iOS pair wins.
 */
export type PaymentRunRangeInput = {
  startDay?: number | string | null
  endDay?: number | string | null
  startDate?: number | string | null
  endDate?: number | string | null
}

export type InvoicingPeriodInput = {
  paymentRunMode?: PaymentRunMode | string | null
  ranges?: readonly PaymentRunRangeInput[] | null
  recurringRunStartDay?: string | null
  recurringRunEndDay?: string | null
}

export type CoverageWindowInput = InvoicingPeriodInput & {
  referenceIso: string
  timeZone?: string | null
  clashLookaheadMode?: ClashLookaheadMode | string | null
  clashLookaheadDays?: number | null
}

export type DayWindow = {
  startDayKey: string
  endDayKey: string
}

export type OrganizationContextSnapshot = {
  organizationId: string
  epoch: number
}

type OrganizationContextState = {
  organizationId: string
  epoch: number
  userId: string
}

const organizationContext: OrganizationContextState = {
  organizationId: '',
  epoch: 0,
  userId: '',
}

export function organizationIdsMatch(lhs?: string | null, rhs?: string | null): boolean {
  const left = String(lhs ?? '').trim().toLowerCase()
  const right = String(rhs ?? '').trim().toLowerCase()
  return left.length > 0 && left === right
}

/** Deduplicate organisation ids after trim. Order is kept. */
export function uniqueOrganizationIds(values: readonly (string | null | undefined)[] = []): string[] {
  const ids: string[] = []
  for (const value of values) {
    const organizationId = String(value || '').trim()
    if (!organizationId) continue
    if (ids.some((existing) => organizationIdsMatch(existing, organizationId))) continue
    ids.push(organizationId)
  }
  return ids
}

/** Web localStorage prefix. iOS already uses `cached_organizationId` — do not invent a second phone key. */
export const WEB_SESSION_ORGANIZATION_STORAGE_PREFIX = 'pp.webActiveOrg:'
export const IOS_SESSION_ORGANIZATION_STORAGE_KEY = 'cached_organizationId'

export function webSessionOrganizationStorageKey(userId: string): string {
  const id = String(userId || '').trim()
  return id ? `${WEB_SESSION_ORGANIZATION_STORAGE_PREFIX}${id}` : ''
}

/**
 * Same-user sign-out must keep this device's company so the next login reopens it.
 * Clear only when a different account is about to use the same slot.
 */
export function shouldClearRememberedOrganization(input: {
  signedOutUserId?: string | null
  nextUserId?: string | null
}): boolean {
  const previous = String(input.signedOutUserId || '').trim()
  const next = String(input.nextUserId || '').trim()
  return Boolean(previous && next && previous !== next)
}

export function rememberedOrganizationSurvivesSignOut(): boolean {
  return !shouldClearRememberedOrganization({ signedOutUserId: 'same', nextUserId: '' })
}

/**
 * Switcher ids. Known companies always stay: remembered, user document,
 * explicit switch, and the last list. A members/creator query that
 * "finishes" can still omit a company this device already knows — that
 * must not hide it. `discoveryIncomplete` is kept so the app can warn.
 */
export function sessionMembershipIds(input: {
  discoveredIds?: readonly (string | null | undefined)[]
  previousIds?: readonly (string | null | undefined)[]
  rememberedOrganizationId?: string | null
  documentOrganizationId?: string | null
  explicitOrganizationId?: string | null
  discoveryIncomplete?: boolean
}): string[] {
  void input.discoveryIncomplete
  return uniqueOrganizationIds([
    ...(input.discoveredIds ?? []),
    ...(input.previousIds ?? []),
    input.explicitOrganizationId,
    input.rememberedOrganizationId,
    input.documentOrganizationId,
  ])
}

/** Firestore may store an organisation id as a string or a path ending in the id. */
export function organizationIdFromValue(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return ''
    if (trimmed.includes('/')) {
      const parts = trimmed.split('/').filter(Boolean)
      return parts[parts.length - 1] || ''
    }
    return trimmed
  }
  if (value && typeof value === 'object' && 'id' in value) {
    return organizationIdFromValue((value as { id?: unknown }).id)
  }
  return ''
}

export function bookingBelongsToOrganization(
  bookingOrganizationId: string | null | undefined,
  currentOrganizationId: string | null | undefined
): boolean {
  return organizationIdsMatch(bookingOrganizationId, currentOrganizationId)
}

/**
 * The company to open before membership reads finish.
 * Explicit switch, then the company this device remembers, then the user document.
 */
export function provisionalOrganizationId(input: {
  explicitOrganizationId?: string | null
  rememberedOrganizationId?: string | null
  documentOrganizationId?: string | null
}): string {
  for (const value of [input.explicitOrganizationId, input.rememberedOrganizationId, input.documentOrganizationId]) {
    const organizationId = String(value || '').trim()
    if (organizationId) return organizationId
  }
  return ''
}

export type OrgAccessProbe = 'allowed' | 'denied' | 'unknown'
export type OrgDocumentRead = 'loaded' | 'missing' | 'failed'
export type MembershipDocumentRead = 'active' | 'pending' | 'missing' | 'failed'

/**
 * Denied only after the organisation document loaded from a confirmed read
 * and this login is not a member, not the creator, and has no active
 * membership. A missing document, a thrown read (permission-denied,
 * not-found, timeout), or an unconfirmed first-tick / cache-only read stays
 * unknown so a remount cannot throw away the remembered company.
 */
export function orgAccessProbeFromReads(input: {
  orgRead: OrgDocumentRead
  membershipRead: MembershipDocumentRead
  listed: boolean
  isCreator: boolean
  unconfirmed?: boolean
}): OrgAccessProbe {
  const belongs = input.membershipRead === 'active' || input.listed || input.isCreator
  if (input.unconfirmed || input.orgRead !== 'loaded' || input.membershipRead === 'failed') {
    return belongs ? 'allowed' : 'unknown'
  }
  if (!belongs) return 'denied'
  return 'allowed'
}

/** A thrown read is never proof they are outside the company. */
export function accessProbeFromReadError(_error?: unknown): OrgAccessProbe {
  return 'unknown'
}

/**
 * Explicit switch, then remembered company, then the user document.
 * Only a definite "not a member" skips a non-document company.
 * A slow or failed read stays on the company already chosen.
 */
export function chooseSessionOrganization(input: {
  explicitOrganizationId?: string | null
  rememberedOrganizationId?: string | null
  documentOrganizationId?: string | null
  probes: ReadonlyMap<string, OrgAccessProbe> | Readonly<Record<string, OrgAccessProbe>>
}): { organizationId: string; persistOrganizationId: string | null } {
  const documentOrganizationId = String(input.documentOrganizationId || '').trim()
  const candidates = uniqueOrganizationIds([
    input.explicitOrganizationId,
    input.rememberedOrganizationId,
    documentOrganizationId,
  ])

  const probeFor = (organizationId: string): OrgAccessProbe => {
    if (input.probes instanceof Map) {
      for (const [key, probe] of input.probes) {
        if (organizationIdsMatch(key, organizationId)) return probe
      }
      return 'unknown'
    }
    for (const [key, probe] of Object.entries(input.probes)) {
      if (organizationIdsMatch(key, organizationId)) return probe
    }
    return 'unknown'
  }

  const rememberedOrganizationId = String(input.rememberedOrganizationId || '').trim()
  const explicitOrganizationId = String(input.explicitOrganizationId || '').trim()
  const persistFor = (organizationId: string): string | null => {
    if (!organizationId) return null
    const chosenIsDocument = organizationIdsMatch(organizationId, documentOrganizationId)
    const chosenIsRemembered = organizationIdsMatch(organizationId, rememberedOrganizationId)
    const chosenIsExplicit = organizationIdsMatch(organizationId, explicitOrganizationId)
    // Never persist the user-document fallback. A remount that missed this
    // device's key (empty remembered) must not write that company over it.
    if (chosenIsDocument && !chosenIsRemembered && !chosenIsExplicit) return null
    return organizationId
  }

  for (const organizationId of candidates) {
    const isDocument = organizationIdsMatch(organizationId, documentOrganizationId)
    if (!isDocument && probeFor(organizationId) === 'denied') continue
    return { organizationId, persistOrganizationId: persistFor(organizationId) }
  }

  return {
    organizationId: documentOrganizationId,
    persistOrganizationId: persistFor(documentOrganizationId),
  }
}

/**
 * One in-memory organisation for this process.
 * Switching company increments the epoch so an in-flight result from the previous company cannot commit.
 * Logout clears the user as well, so the next account cannot reuse the previous epoch.
 */
export function adoptCurrentOrganization(organizationId: string, userId = organizationContext.userId): OrganizationContextSnapshot {
  const nextOrganizationId = String(organizationId || '').trim()
  const nextUserId = String(userId || '').trim()
  const sameUser = nextUserId === organizationContext.userId
  const sameOrganization = organizationIdsMatch(organizationContext.organizationId, nextOrganizationId)
  if (!sameUser || !sameOrganization) {
    organizationContext.epoch += 1
    organizationContext.organizationId = nextOrganizationId
    organizationContext.userId = nextUserId
  }
  return captureOrganizationContext()
}

export function captureOrganizationContext(): OrganizationContextSnapshot {
  return {
    organizationId: organizationContext.organizationId,
    epoch: organizationContext.epoch,
  }
}

export function currentOrganizationId(): string {
  return organizationContext.organizationId
}

/**
 * True only when this result still belongs to the organisation that is open now.
 * Before the first adoptCurrentOrganization call, loads are not gated, so tests and
 * boot code that have not chosen a company yet keep their existing behaviour.
 */
export function organizationContextStillCurrent(
  requestOrganizationId: string,
  captured: OrganizationContextSnapshot
): boolean {
  if (!organizationContext.organizationId && organizationContext.epoch === 0) return true
  return (
    captured.epoch === organizationContext.epoch &&
    organizationIdsMatch(requestOrganizationId, organizationContext.organizationId) &&
    organizationIdsMatch(requestOrganizationId, captured.organizationId)
  )
}

export function resetOrganizationContextForTests(): void {
  organizationContext.organizationId = ''
  organizationContext.epoch = 0
  organizationContext.userId = ''
}

export type MinuteInterval = { start: number; end: number }

/** Half-open minute intervals. Touching endpoints are not a clash. */
export function intervalsOverlap(a: MinuteInterval, b: MinuteInterval): boolean {
  return a.start < b.end && b.start < a.end
}

/**
 * One person's bookings on one day that clash: groups of two or more whose
 * intervals overlap, directly or through another booking (A–B and B–C is one
 * group of three). Returns indexes into `intervals`, each group ascending,
 * groups ordered by their first index, so both apps number clash rows the
 * same way. A null interval never clashes; touching intervals do not clash.
 */
export function overlappingIntervalGroups(intervals: ReadonlyArray<MinuteInterval | null | undefined>): number[][] {
  const n = intervals.length
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const linked = new Array<boolean>(n).fill(false)
  for (let i = 0; i < n; i++) {
    const a = intervals[i]
    if (!a) continue
    for (let j = i + 1; j < n; j++) {
      const b = intervals[j]
      if (!b || !intervalsOverlap(a, b)) continue
      linked[i] = true
      linked[j] = true
      const ra = find(i)
      const rb = find(j)
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
    }
  }
  const groups = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    if (!linked[i]) continue
    const root = find(i)
    const list = groups.get(root) || []
    list.push(i)
    groups.set(root, list)
  }
  return [...groups.values()].filter((group) => group.length >= 2).sort((a, b) => a[0] - b[0])
}

// ─── Standard day, AM and PM ─────────────────────────────────────────────────
//
// One definition of the working day and of its two halves, used by booking
// clashes, half-day pay, and every screen that draws a stored AM/PM booking.
//
// Rulebook 1.20.0: `halfDayWindows` is the LEGACY BOOKING split. New Monday–Friday
// bookings are Full day or Custom only (`allowedTimeSlotsOnDay`); a stored AM / PM
// booking keeps this split and its pay unchanged. Annual leave halves are
// `leaveHalfDayWindows` (the exact middle of the day, ignoring the break) and
// never this function.
//
// Rule
//   1. The standard day is [standardDayStart, standardDayEnd) from organisation
//      settings. An unparsable or inverted pair falls back to 07:30–16:00.
//      A break field the organisation has not set falls back to 12:00–12:30.
//   2. The break window splits the day when it is usable: valid, strictly inside
//      the day, and leaving at least MIN_HALF_DAY_MINUTES on each side.
//      AM = [dayStart, breakStart). PM = [breakEnd, dayEnd). The break belongs to
//      neither half, so an AM booking and a PM booking never touch.
//   3. Otherwise the day is split at its wall-clock midpoint (floored to the
//      minute). AM = [dayStart, mid). PM = [mid, dayEnd). A company on
//      13:00–19:00 with the default 12:00–12:30 break gets AM 13:00–16:00 and
//      PM 16:00–19:00.
//   4. FULL DAY is the whole standard day.
//   5. Pay for a named slot stays `paidHoursForNamedSlot`: FULL DAY is the
//      standard paid hours, AM and PM are each half. The clock windows above are
//      for clashes and cover; they do not change what a half day pays.

export const CANONICAL_STANDARD_DAY: Readonly<MinuteInterval> = { start: 7 * 60 + 30, end: 16 * 60 }
export const CANONICAL_STANDARD_BREAK: Readonly<MinuteInterval> = { start: 12 * 60, end: 12 * 60 + 30 }
export const MIN_HALF_DAY_MINUTES = 60

export type StandardDayInput = {
  standardDayStart?: string | null
  standardDayEnd?: string | null
  breakWindowStart?: string | null
  breakWindowEnd?: string | null
}

export type HalfDayWindows = {
  day: MinuteInterval
  am: MinuteInterval
  pm: MinuteInterval
  /** Which rule produced the split. */
  pivot: 'break' | 'midpoint'
  /** The break that separates AM from PM, when `pivot` is `break`. */
  breakWindow: MinuteInterval | null
}

/** "HH:mm" or "H:mm" to minutes since midnight. Anything else is null. */
export function parseClockMinutes(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 24 * 60 ? Math.round(value) : null
  }
  const text = String(value ?? '').trim()
  const match = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 24 || minutes > 59) return null
  const total = hours * 60 + minutes
  return total <= 24 * 60 ? total : null
}

export function formatClockMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.min(Math.round(minutes), 24 * 60))
  const hours = Math.floor(clamped / 60)
  const mins = clamped % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

/** The organisation's standard day. Invalid settings fall back to 07:30–16:00. */
export function standardDayWindow(input?: StandardDayInput | null): MinuteInterval {
  const start = parseClockMinutes(input?.standardDayStart)
  const end = parseClockMinutes(input?.standardDayEnd)
  if (start == null || end == null || end <= start) return { ...CANONICAL_STANDARD_DAY }
  return { start, end }
}

/**
 * The organisation's unpaid break as set, with the 12:00–12:30 default for a
 * field that was never set. Null when the pair does not form a window. This is
 * the break pay subtracts; whether it also splits AM from PM is `halfDayWindows`.
 */
export function standardBreakWindow(input?: StandardDayInput | null): MinuteInterval | null {
  const start = input?.breakWindowStart == null ? CANONICAL_STANDARD_BREAK.start : parseClockMinutes(input.breakWindowStart)
  const end = input?.breakWindowEnd == null ? CANONICAL_STANDARD_BREAK.end : parseClockMinutes(input.breakWindowEnd)
  if (start == null || end == null || end <= start) return null
  return { start, end }
}

/** AM and PM for the organisation. See the rule above. */
export function halfDayWindows(input?: StandardDayInput | null): HalfDayWindows {
  const day = standardDayWindow(input)
  const breakWindow = standardBreakWindow(input)
  const breakStart = breakWindow?.start ?? null
  const breakEnd = breakWindow?.end ?? null
  const breakUsable =
    breakStart != null &&
    breakEnd != null &&
    breakStart - day.start >= MIN_HALF_DAY_MINUTES &&
    day.end - breakEnd >= MIN_HALF_DAY_MINUTES
  if (breakUsable) {
    return {
      day,
      am: { start: day.start, end: breakStart },
      pm: { start: breakEnd, end: day.end },
      pivot: 'break',
      breakWindow: { start: breakStart, end: breakEnd },
    }
  }
  const mid = day.start + Math.floor((day.end - day.start) / 2)
  return {
    day,
    am: { start: day.start, end: mid },
    pm: { start: mid, end: day.end },
    pivot: 'midpoint',
    breakWindow: null,
  }
}

export type LeaveHalfDayWindows = {
  day: MinuteInterval
  am: MinuteInterval
  pm: MinuteInterval
}

/**
 * Rulebook 1.20.0 §9: the halves of the Monday–Friday working day for ANNUAL LEAVE only — split at the exact middle of
 * the standard day (floored to the minute), ignoring the break. 06:30–14:30 → AM 06:30–10:30, PM 10:30–14:30;
 * 10:00–18:00 → AM 10:00–14:00, PM 14:00–18:00. Used by every leave display, `bookingLeaveConflicts`,
 * `leaveCoverageRows` and timesheet leave lines. Stored AM / PM bookings keep `halfDayWindows`; leave day counting
 * (0.5 / 1, `leaveRecordDayKeys`, `annualLeaveBalance`) is unchanged.
 */
export function leaveHalfDayWindows(input?: StandardDayInput | null): LeaveHalfDayWindows {
  const day = standardDayWindow(input)
  const mid = day.start + Math.floor((day.end - day.start) / 2)
  return { day, am: { start: day.start, end: mid }, pm: { start: mid, end: day.end } }
}

/**
 * Rulebook 1.20.0 §9: the clock a booking occupies when it is compared with annual leave. A stored named AM / PM booking
 * is that half of the leave day (`leaveHalfDayWindows`), so an AM booking and PM leave never clash and an AM booking
 * covers the morning of a PM-leave day; FULL DAY is the whole day; custom hours are their own clock times
 * (`slotInterval`).
 */
export function leaveComparableInterval(booking: SlotIntervalInput, dayInput?: StandardDayInput | null): MinuteInterval | null {
  const start = parseClockMinutes(booking.workStartTime)
  const end = parseClockMinutes(booking.workEndTime)
  const kind = namedSlotKind(booking.timeSlot)
  if ((kind === 'AM' || kind === 'PM') && !(start != null && end != null && start !== end)) {
    const halves = leaveHalfDayWindows(dayInput)
    return { ...(kind === 'AM' ? halves.am : halves.pm) }
  }
  return slotInterval(booking, dayInput)
}

/**
 * Rulebook 1.20.0 §9: the label for a leave day's slot with its clock range from `leaveHalfDayWindows`:
 * "Full day", "AM 06:30–10:30", "PM 10:30–14:30".
 */
export function leaveHalfDayLabel(timeSlot: string | null | undefined, dayInput?: StandardDayInput | null): string {
  const kind = namedSlotKind(timeSlot)
  if (kind !== 'AM' && kind !== 'PM') return 'Full day'
  const halves = leaveHalfDayWindows(dayInput)
  const half = kind === 'AM' ? halves.am : halves.pm
  return `${kind} ${formatClockMinutes(half.start)}–${formatClockMinutes(half.end)}`
}

export type NamedSlotKind = 'FULL_DAY' | 'AM' | 'PM' | 'CUSTOM' | 'EVENING' | 'OVERTIME' | 'UNKNOWN'

/** Normalises every spelling both apps have stored: FULL DAY, FULL_DAY, Morning, Afternoon, CUSTOM_HOURS. */
export function namedSlotKind(timeSlot: string | null | undefined): NamedSlotKind {
  const normalized = String(timeSlot || '').trim().toUpperCase().replace(/_/g, ' ')
  if (!normalized) return 'UNKNOWN'
  if (normalized.includes('FULL')) return 'FULL_DAY'
  if (normalized === 'AM' || normalized.includes('MORNING')) return 'AM'
  if (normalized === 'PM' || normalized.includes('AFTERNOON')) return 'PM'
  if (normalized.includes('CUSTOM')) return 'CUSTOM'
  if (normalized.includes('EVENING')) return 'EVENING'
  if (normalized.includes('OVERTIME')) return 'OVERTIME'
  return 'UNKNOWN'
}

export type SlotIntervalInput = {
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
}

/**
 * The clock interval a booking occupies.
 * Explicit work times win. Named slots use the organisation's day and halves.
 * A custom slot without times, and an unknown slot, occupy the whole day.
 * Evening is the four hours after the day; overtime is the two hours after that.
 * Rulebook 1.13.0 §5 (owner decisions round 4, Q5): a finish before the start runs past midnight, so the
 * interval is the real clock time on the start day: 22:00–02:00 is `{ start: 1320, end: 1560 }` (the end past
 * 24:00). `overnightCarryInterval` is the part of it on the next morning, for that day's clash checks.
 */
export function slotInterval(booking: SlotIntervalInput, dayInput?: StandardDayInput | null): MinuteInterval | null {
  const start = parseClockMinutes(booking.workStartTime)
  const end = parseClockMinutes(booking.workEndTime)
  if (start != null && end != null && end > start) return { start, end }
  if (start != null && end != null && end < start) return { start, end: end + 24 * 60 }
  const windows = halfDayWindows(dayInput)
  switch (namedSlotKind(booking.timeSlot)) {
    case 'AM':
      return { ...windows.am }
    case 'PM':
      return { ...windows.pm }
    case 'EVENING': {
      const eveningEnd = Math.min(windows.day.end + 240, 24 * 60)
      return eveningEnd > windows.day.end ? { start: windows.day.end, end: eveningEnd } : null
    }
    case 'OVERTIME': {
      const overtimeStart = Math.min(windows.day.end + 240, 24 * 60)
      const overtimeEnd = Math.min(windows.day.end + 360, 24 * 60)
      return overtimeEnd > overtimeStart ? { start: overtimeStart, end: overtimeEnd } : null
    }
    default:
      return { ...windows.day }
  }
}

/** True when the interval runs past midnight (`slotInterval` of an overnight booking). */
export function intervalCrossesMidnight(interval: MinuteInterval | null | undefined): boolean {
  return Boolean(interval && interval.end > 24 * 60)
}

/**
 * Rulebook 1.13.0 §5: the part of an overnight interval that falls on the next calendar day, in that day's
 * minutes (22:00–02:00 → `{ start: -120, end: 120 }`, i.e. the booking measured from the next midnight). Null when
 * the interval does not cross midnight. Clash and overlap checks on the next day compare it with that day's bookings,
 * so a night shift that ends at 06:00 clashes with a 05:00 start the next morning; touching times still do not.
 */
export function overnightCarryInterval(interval: MinuteInterval | null | undefined): MinuteInterval | null {
  if (!interval || !intervalCrossesMidnight(interval)) return null
  return { start: interval.start - 24 * 60, end: interval.end - 24 * 60 }
}

/** The calendar day after a `YYYY-MM-DD` key (plain calendar arithmetic, zone independent). Empty when not a key. */
export function nextCalendarDayKey(dayKey: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || '').trim())
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1))
  return date.toISOString().slice(0, 10)
}

/** Sorted, merged copy of the intervals. Touching intervals join. */
export function mergeMinuteIntervals(intervals: readonly MinuteInterval[]): MinuteInterval[] {
  const sorted = intervals
    .filter((interval) => interval.end > interval.start)
    .map((interval) => ({ ...interval }))
    .sort((a, b) => a.start - b.start)
  const merged: MinuteInterval[] = []
  for (const interval of sorted) {
    const last = merged[merged.length - 1]
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end)
    else merged.push(interval)
  }
  return merged
}

/** The parts of `window` that none of `covered` reaches. */
export function subtractMinuteIntervals(window: MinuteInterval, covered: readonly MinuteInterval[]): MinuteInterval[] {
  const gaps: MinuteInterval[] = []
  let cursor = window.start
  for (const interval of mergeMinuteIntervals(covered)) {
    if (interval.end <= cursor) continue
    if (interval.start >= window.end) break
    if (interval.start > cursor) gaps.push({ start: cursor, end: Math.min(interval.start, window.end) })
    cursor = Math.max(cursor, interval.end)
    if (cursor >= window.end) break
  }
  if (cursor < window.end) gaps.push({ start: cursor, end: window.end })
  return gaps
}

/**
 * Named booking slots. FULL DAY and FULL_DAY are the same business day.
 * AM and PM are each half of the organisation's standard paid day.
 * Custom clock times and overtime stay in the payroll engines; they must call this for named slots.
 */
export function paidHoursForNamedSlot(timeSlot: string | null | undefined, standardPaidHours = 8): number | null {
  const normalized = String(timeSlot || '').trim().toUpperCase().replace(/_/g, ' ')
  const standard = Number.isFinite(standardPaidHours) && standardPaidHours > 0 ? standardPaidHours : 8
  if (normalized.includes('FULL')) return standard
  if (normalized === 'AM' || normalized === 'PM') return standard / 2
  return null
}

function zoneOf(timeZone?: string | null): string {
  const value = String(timeZone || '').trim()
  return value || CANONICAL_TIME_ZONE
}

function isoWeekdayIndex(day: string | null | undefined): number {
  const index = WEEKDAYS.indexOf(String(day || '').trim().toLowerCase() as (typeof WEEKDAYS)[number])
  return index >= 0 ? index + 1 : 5
}

function weekdayOnOrBefore(reference: Date, isoWeekday: number, timeZone: string): Date {
  const current = isoWeekdayInZone(reference, timeZone)
  const delta = current >= isoWeekday ? current - isoWeekday : current + 7 - isoWeekday
  return addDaysInZone(midnightInZone(reference, timeZone), -delta, timeZone)
}

function weekdayOnOrAfter(reference: Date, isoWeekday: number, timeZone: string): Date {
  const current = isoWeekdayInZone(reference, timeZone)
  const delta = current <= isoWeekday ? isoWeekday - current : 7 - current + isoWeekday
  return addDaysInZone(midnightInZone(reference, timeZone), delta, timeZone)
}

function dayInMonth(monthAnchor: Date, day: number, timeZone: string): Date {
  const { y, m } = partsInZone(monthAnchor, timeZone)
  const dim = daysInZoneMonth(monthAnchor, timeZone)
  const clamped = Math.min(Math.max(day, 1), dim)
  return dateFromDayKeyInZone(
    `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`,
    timeZone
  )
}

function shiftMonth(reference: Date, offset: number, timeZone: string): Date {
  const { y, m } = partsInZone(reference, timeZone)
  // 1.12.0: the 1st of the shifted month as a day key, then its local midnight (never UTC noon, which is the next
  // local day at UTC+12 and later).
  const first = new Date(Date.UTC(y, m - 1 + offset, 1))
  return dateFromDayKeyInZone(`${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-01`, timeZone)
}

/** Day-of-month 1–31. 0, blank, and anything else are missing. */
export function paymentRunMonthDay(value: unknown): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : 0
}

/**
 * Resolve one payment-run row to `startDay`/`endDay`.
 * Prefer `startDate`/`endDate` when they are valid so a leftover web 1–16
 * cannot override an iOS-saved 1–15. Fall back to `startDay`/`endDay` when
 * the iOS pair is missing. A web-only 1–16 save is kept.
 */
export function normalizePaymentRunRange(
  row: PaymentRunRangeInput | null | undefined
): PaymentRunRange | null {
  if (!row) return null
  const startDay = paymentRunMonthDay(row.startDate) || paymentRunMonthDay(row.startDay)
  const endDay = paymentRunMonthDay(row.endDate) || paymentRunMonthDay(row.endDay)
  if (startDay <= 0 || endDay <= 0) return null
  return { startDay, endDay }
}

function usableRanges(ranges: readonly PaymentRunRangeInput[] | null | undefined): PaymentRunRange[] {
  return (ranges ?? [])
    .map((range) => normalizePaymentRunRange(range))
    .filter((range): range is PaymentRunRange => range != null)
    .slice(0, 2)
}

function rangeContainsDay(range: PaymentRunRange, dayOfMonth: number): boolean {
  if (range.startDay <= range.endDay) {
    return dayOfMonth >= range.startDay && dayOfMonth <= range.endDay
  }
  return dayOfMonth >= range.startDay || dayOfMonth <= range.endDay
}

function boundsForRange(range: PaymentRunRange, reference: Date, timeZone: string): DayWindow {
  const dayOfMonth = dayOfMonthInZone(reference, timeZone)
  const monthAnchor = shiftMonth(reference, 0, timeZone)
  if (range.startDay <= range.endDay) {
    return {
      startDayKey: dayKeyInZone(dayInMonth(monthAnchor, range.startDay, timeZone), timeZone),
      endDayKey: dayKeyInZone(dayInMonth(monthAnchor, range.endDay, timeZone), timeZone),
    }
  }
  if (dayOfMonth >= range.startDay) {
    const nextMonth = shiftMonth(reference, 1, timeZone)
    return {
      startDayKey: dayKeyInZone(dayInMonth(monthAnchor, range.startDay, timeZone), timeZone),
      endDayKey: dayKeyInZone(dayInMonth(nextMonth, range.endDay, timeZone), timeZone),
    }
  }
  const previousMonth = shiftMonth(reference, -1, timeZone)
  return {
    startDayKey: dayKeyInZone(dayInMonth(previousMonth, range.startDay, timeZone), timeZone),
    endDayKey: dayKeyInZone(dayInMonth(monthAnchor, range.endDay, timeZone), timeZone),
  }
}

/** Payment-run segment that contains the reference instant, in the organisation time zone. */
export function invoicingPeriod(input: CoverageWindowInput): DayWindow {
  const timeZone = zoneOf(input.timeZone)
  const reference = midnightInZone(new Date(input.referenceIso), timeZone)
  if (String(input.paymentRunMode || 'date_ranges') === 'recurring_timeframe') {
    return recurringPeriod(reference, input, timeZone)
  }
  return dateRangePeriod(reference, input.ranges, timeZone)
}

function dateRangePeriod(
  reference: Date,
  ranges: readonly PaymentRunRangeInput[] | null | undefined,
  timeZone: string
): DayWindow {
  const parsed = usableRanges(ranges)
  const effective = parsed.length > 0 ? parsed : CANONICAL_HALF_MONTH_RANGES
  const dayOfMonth = dayOfMonthInZone(reference, timeZone)
  const match = effective.find((range) => rangeContainsDay(range, dayOfMonth))
  if (match) return boundsForRange(match, reference, timeZone)
  const fallback = effective.reduce((latest, range) => (range.endDay > latest.endDay ? range : latest))
  return boundsForRange(fallback, reference, timeZone)
}

function recurringPeriod(reference: Date, input: InvoicingPeriodInput, timeZone: string): DayWindow {
  const startWd = isoWeekdayIndex(input.recurringRunStartDay || 'monday')
  const endWd = isoWeekdayIndex(input.recurringRunEndDay || 'sunday')
  let periodStart = weekdayOnOrBefore(reference, startWd, timeZone)
  let periodEnd = weekdayOnOrAfter(periodStart, endWd, timeZone)
  if (dayKeyInZone(periodEnd, timeZone) < dayKeyInZone(periodStart, timeZone)) {
    periodEnd = addDaysInZone(periodEnd, 7, timeZone)
  }
  if (dayKeyInZone(reference, timeZone) > dayKeyInZone(periodEnd, timeZone)) {
    periodStart = addDaysInZone(periodStart, 7, timeZone)
    periodEnd = weekdayOnOrAfter(periodStart, endWd, timeZone)
    if (dayKeyInZone(periodEnd, timeZone) < dayKeyInZone(periodStart, timeZone)) {
      periodEnd = addDaysInZone(periodEnd, 7, timeZone)
    }
  }
  return {
    startDayKey: dayKeyInZone(periodStart, timeZone),
    endDayKey: dayKeyInZone(periodEnd, timeZone),
  }
}

/** Same shape as `StandardDayInput`; kept as the name `standardDayCoverage` callers use. */
export type StandardDayPolicy = StandardDayInput

export type StandardDayBooking = {
  timeSlot?: string | null
  workStart?: string | null
  workEnd?: string | null
  /** iOS / Firestore booking clock fields. Same meaning as `workStart` / `workEnd`. */
  workStartTime?: string | null
  workEndTime?: string | null
}

export type StandardDayCoverage = {
  requiredHours: number
  coveredHours: number
  missingHours: number
}

function intervalMinutes(intervals: readonly MinuteInterval[]): number {
  return intervals.reduce((sum, interval) => sum + (interval.end - interval.start), 0)
}

function roundCoverageHours(hours: number): number {
  return Math.round(hours * 100) / 100
}

/** `intervals` with `cut` removed from each. */
function withoutInterval(intervals: readonly MinuteInterval[], cut: MinuteInterval | null): MinuteInterval[] {
  if (!cut) return intervals.map((interval) => ({ ...interval }))
  return intervals.flatMap((interval) => subtractMinuteIntervals(interval, [cut]))
}

/**
 * The part of the standard day a booking covers.
 * A full-day slot, or no slot at all, is the whole day. AM and PM are the
 * organisation's halves from `halfDayWindows`. Any other slot uses its clock
 * times when they form a window, otherwise the whole day.
 */
function bookingCoverInterval(booking: StandardDayBooking, windows: HalfDayWindows): MinuteInterval | null {
  switch (namedSlotKind(booking.timeSlot)) {
    case 'UNKNOWN':
    case 'FULL_DAY':
      return { ...windows.day }
    case 'AM':
      return windows.am.end > windows.am.start ? { ...windows.am } : null
    case 'PM':
      return windows.pm.end > windows.pm.start ? { ...windows.pm } : null
    default: {
      const start = parseClockMinutes(booking.workStart ?? booking.workStartTime)
      const end = parseClockMinutes(booking.workEnd ?? booking.workEndTime)
      if (start != null && end != null && end > start) return { start, end }
      return { ...windows.day }
    }
  }
}

/**
 * Hours of the organisation standard day a person's bookings cover.
 * The required window is the standard day minus the unpaid break
 * (07:30–16:00 with a 12:00–12:30 break is 8 hours). A full-day slot covers that
 * window. AM covers the morning half and PM the afternoon half (`halfDayWindows`).
 * Custom clock times count only where they overlap the required window.
 * Hours outside the standard day do not cover it. Overlapping bookings merge.
 * A booking with no slot is a full day, so older callers stay compatible.
 */
export function standardDayCoverage(
  policy: StandardDayPolicy,
  bookings: readonly StandardDayBooking[]
): StandardDayCoverage {
  const windows = halfDayWindows(policy)
  const unpaidBreak = standardBreakWindow(policy)
  const required = withoutInterval([windows.day], unpaidBreak)
  const requiredHours = roundCoverageHours(intervalMinutes(required) / 60)
  const covered: MinuteInterval[] = []
  for (const booking of bookings) {
    const interval = bookingCoverInterval(booking, windows)
    if (!interval) continue
    const start = Math.max(interval.start, windows.day.start)
    const end = Math.min(interval.end, windows.day.end)
    if (end > start) covered.push({ start, end })
  }
  const inside = withoutInterval(mergeMinuteIntervals(covered), unpaidBreak)
  const coveredHours = roundCoverageHours(Math.min(requiredHours, intervalMinutes(inside) / 60))
  return {
    requiredHours,
    coveredHours,
    missingHours: roundCoverageHours(Math.max(0, requiredHours - coveredHours)),
  }
}

/**
 * Rulebook 1.19.0 §5: hours of a set clock window (a weekend day's "Hours to cover") a person's bookings cover. Time
 * inside `breakWindow` (that day's lunch-break window) never needs covering, so two bookings either side of lunch
 * cover the window. FULL DAY / AM / PM and bookings without clock times use the policy's standard day and halves
 * (`halfDayWindows`), clipped to the window. Missing = uncovered minutes of the window outside the break.
 */
export function windowCoverage(
  window: MinuteInterval,
  policy: StandardDayPolicy,
  bookings: readonly StandardDayBooking[],
  breakWindow?: MinuteInterval | null
): StandardDayCoverage {
  const lunch = breakWindow && breakWindow.end > breakWindow.start ? breakWindow : null
  const required = withoutInterval([window], lunch)
  const requiredHours = roundCoverageHours(intervalMinutes(required) / 60)
  const windows = halfDayWindows(policy)
  const covered: MinuteInterval[] = []
  for (const booking of bookings) {
    const interval = bookingCoverInterval(booking, windows)
    if (!interval) continue
    const start = Math.max(interval.start, window.start)
    const end = Math.min(interval.end, window.end)
    if (end > start) covered.push({ start, end })
  }
  const inside = withoutInterval(mergeMinuteIntervals(covered), lunch)
  const coveredHours = roundCoverageHours(Math.min(requiredHours, intervalMinutes(inside) / 60))
  return { requiredHours, coveredHours, missingHours: roundCoverageHours(Math.max(0, requiredHours - coveredHours)) }
}

/** Days used when a saved "Set number of days" value is missing or not a whole number of at least 1. */
export const FALLBACK_LOOKAHEAD_DAYS = 7

/** Why a scan window is not exactly what the organisation saved. Shown as a notice, never silently. */
export type CoverageFallbackReason = 'lookaheadDaysMissing' | 'lookaheadDaysInvalid'

export type CoverageWindowResult = DayWindow & {
  /** Set when "Set number of days" had no usable N and the window used `FALLBACK_LOOKAHEAD_DAYS`. */
  fallbackReason?: CoverageFallbackReason
}

function lookaheadDaysOrFallback(raw: unknown): { days: number; fallbackReason?: CoverageFallbackReason } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { days: FALLBACK_LOOKAHEAD_DAYS, fallbackReason: 'lookaheadDaysMissing' }
  }
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || Math.round(n) < 1) {
    return { days: FALLBACK_LOOKAHEAD_DAYS, fallbackReason: 'lookaheadDaysInvalid' }
  }
  return { days: Math.min(Math.round(n), 366) }
}

/**
 * Inclusive warning scan window.
 * numberOfDays: today through today+(N-1). A missing or invalid N (not a number, or below 1) uses 7 days
 * and sets `fallbackReason` so the screen can say so.
 * endOfWorkingWeek: Monday through Friday of the organisation week.
 * Weekend days are not part of this window. The include-weekends toggle adds them
 * only for unbooked labour.
 * endOfInvoicingPeriod: the payment-run segment that contains today.
 * Missing ranges use the half-month default, not the device calendar and not a 1–2 placeholder.
 */
export function coverageWindow(input: CoverageWindowInput): CoverageWindowResult {
  const timeZone = zoneOf(input.timeZone)
  const today = midnightInZone(new Date(input.referenceIso), timeZone)
  const todayKey = dayKeyInZone(today, timeZone)
  const mode = String(input.clashLookaheadMode || 'endOfWorkingWeek')
  if (mode === 'numberOfDays') {
    const lookahead = lookaheadDaysOrFallback(input.clashLookaheadDays)
    const window: CoverageWindowResult = {
      startDayKey: todayKey,
      endDayKey: dayKeyInZone(addDaysInZone(today, lookahead.days - 1, timeZone), timeZone),
    }
    if (lookahead.fallbackReason) window.fallbackReason = lookahead.fallbackReason
    return window
  }
  if (mode === 'endOfInvoicingPeriod') {
    return invoicingPeriod({ ...input, referenceIso: today.toISOString(), timeZone })
  }
  const iso = isoWeekdayInZone(today, timeZone)
  return {
    startDayKey: dayKeyInZone(addDaysInZone(today, -(iso - 1), timeZone), timeZone),
    endDayKey: dayKeyInZone(addDaysInZone(today, 5 - iso, timeZone), timeZone),
  }
}

export type ClashScanDaysInput = CoverageWindowInput & {
  /**
   * Organisation day keys that hold at least one booking (operative or manager). Optional: when left out,
   * every weekend day of the current week counts as booked (a clash row only exists on a booked day).
   */
  bookedDayKeys?: readonly string[] | null
}

export type ClashScanDays = CoverageWindowResult & {
  /** Every day key clashes are checked on, ascending. `startDayKey`/`endDayKey` are its first and last. */
  dayKeys: string[]
}

/**
 * Days booking clashes are checked on.
 * Clashes follow the scan window (`coverageWindow`). Full week is Monday–Friday, and a Saturday or Sunday of
 * the current Monday–Sunday week is added when that day has a booking. Set number of days and Invoicing
 * period are calendar days, so their weekend days are already checked whenever they hold a booking.
 * The include-weekends toggle is only for unbooked labour and does not change this.
 */
export function clashScanDays(input: ClashScanDaysInput): ClashScanDays {
  const timeZone = zoneOf(input.timeZone)
  const window = coverageWindow(input)
  const keys: string[] = []
  let cursor = dateFromDayKeyInZone(window.startDayKey, timeZone)
  while (keys.length <= 400) {
    const key = dayKeyInZone(cursor, timeZone)
    if (key > window.endDayKey) break
    keys.push(key)
    cursor = addDaysInZone(cursor, 1, timeZone)
  }
  const mode = String(input.clashLookaheadMode || 'endOfWorkingWeek')
  if (mode === 'endOfWorkingWeek') {
    const booked = input.bookedDayKeys == null ? null : new Set(input.bookedDayKeys.map((key) => String(key)))
    const friday = dateFromDayKeyInZone(window.endDayKey, timeZone)
    for (const offset of [1, 2]) {
      const key = dayKeyInZone(addDaysInZone(friday, offset, timeZone), timeZone)
      if (!booked || booked.has(key)) keys.push(key)
    }
  }
  const result: ClashScanDays = {
    ...window,
    startDayKey: keys[0] ?? window.startDayKey,
    endDayKey: keys[keys.length - 1] ?? window.endDayKey,
    dayKeys: keys,
  }
  return result
}

export type UnbookedScanDaysInput = CoverageWindowInput & {
  /** `warningDetection.includeWeekendsForUnbookedLabour`. Either name is read. */
  includeWeekends?: boolean | null
  includeWeekendsForUnbookedLabour?: boolean | null
  /**
   * Rulebook 1.19.0: `warningDetection.weekendCoverage` (parsed). A Saturday or Sunday whose toggle is off is not
   * scanned. Missing → both on while include-weekends is on (as before 1.19.0).
   */
  weekendCoverage?: { saturday?: { enabled?: boolean } | null; sunday?: { enabled?: boolean } | null } | null
  /** Rulebook 1.120.0 §5: the region's bank holidays (day keys); a bank holiday is not an unbooked day. Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}

/**
 * Days the unbooked-labour scan covers, ascending — the same days `unbookedLabourRows` loops over when given
 * `startDayKey`/`endDayKey` from here and the same include-weekends flag.
 * The window is `coverageWindow`. Full week ends on Friday; with include-weekends on, it runs to Sunday of the
 * same Monday–Sunday week. Set number of days and Invoicing period keep their calendar days. Saturday and
 * Sunday are listed only when include-weekends is on (in every mode); otherwise weekdays only.
 * 1.19.0: a Saturday or Sunday whose `weekendCoverage` toggle is off is not listed. Clash days are `clashScanDays`.
 */
export function unbookedScanDays(input: UnbookedScanDaysInput): ClashScanDays {
  const timeZone = zoneOf(input.timeZone)
  const window = coverageWindow(input)
  const includeWeekends = input.includeWeekends === true || input.includeWeekendsForUnbookedLabour === true
  const mode = String(input.clashLookaheadMode || 'endOfWorkingWeek')
  const bankHolidays = new Set(input.bankHolidayDayKeys || [])
  let endDayKey = window.endDayKey
  if (mode === 'endOfWorkingWeek' && includeWeekends) {
    const end = dateFromDayKeyInZone(window.endDayKey, timeZone)
    const iso = isoWeekdayInZone(end, timeZone)
    if (iso >= 1 && iso <= 5) endDayKey = dayKeyInZone(addDaysInZone(end, 7 - iso, timeZone), timeZone)
  }
  const keys: string[] = []
  let cursor = dateFromDayKeyInZone(window.startDayKey, timeZone)
  while (keys.length <= 400) {
    const key = dayKeyInZone(cursor, timeZone)
    if (key > endDayKey) break
    const iso = isoWeekdayInZone(cursor, timeZone)
    const weekendOn =
      iso === 6 ? input.weekendCoverage?.saturday?.enabled !== false : iso === 7 ? input.weekendCoverage?.sunday?.enabled !== false : true
    if (((includeWeekends && weekendOn) || (iso >= 1 && iso <= 5)) && !bankHolidays.has(key)) keys.push(key)
    cursor = addDaysInZone(cursor, 1, timeZone)
  }
  const result: ClashScanDays = { ...window, endDayKey, dayKeys: keys }
  return result
}

/**
 * The notice the settings screen and the Warnings screen show when "Set number of days" could not be used and
 * 7 days were scanned (`coverageWindow` → `fallbackReason`, `parseWarningDetection` →
 * `clashLookaheadDaysFallback`). Null when there is no fallback.
 */
export function warningLookaheadFallbackNotice(reason: CoverageFallbackReason | string | null | undefined): string | null {
  if (reason === 'lookaheadDaysMissing') {
    return 'No number of days is saved for this company, so warnings scan 7 days (today and the next 6). Choose a number and save to change it.'
  }
  if (reason === 'lookaheadDaysInvalid') {
    return 'The saved number of days is not valid, so warnings scan 7 days (today and the next 6). Choose a number and save to fix it.'
  }
  return null
}

export function dayKeyInOrganizationZone(referenceIso: string, timeZone?: string | null): string {
  return dayKeyInZone(new Date(referenceIso), zoneOf(timeZone))
}

/** Cache and persistence keys for organisation-scoped data. */
export function organizationScopedKey(kind: string, organizationId: string, userId = ''): string {
  const org = String(organizationId || '').trim().toLowerCase()
  const user = String(userId || '').trim()
  return user ? `${kind}:${user}:${org}` : `${kind}:${org}`
}
