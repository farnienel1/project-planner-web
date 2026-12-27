import { format } from 'date-fns'
import type { Booking, Operative, Project, User } from '@/types'
import { detectOperativeClashes, type OperativeBookingClash } from '@/lib/scheduling/bookingClashUtils'
import { clockText } from '@/lib/warnings/clashIntervals'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { slotKey, slotToFirestore, type ScheduleDateSlot } from '@/lib/scheduling/scheduleUtils'
import type { SchedulablePerson, SchedulablePersonKind } from '@/lib/scheduling/scheduleRosterUtils'
import { ORPHAN_BOOKING_LABEL, bookingConflictAnswerHolds, bookingRequestClashIds, isSameBookingRequest, normalizeDocumentId, type BookingLeaveConflict, type BookingReplaceRef, type PayrollTimePolicyState } from '@/lib/canonical'
import { dayKey as orgDayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { calendarDayKey, organizationMidnightOfCalendarDate } from '@/lib/orgTime/organizationWeek'
import { managerBookingIdentityInput } from '@/lib/scheduling/bookingRequestIdentity'
import { leaveCheckPersonForBookingId, leaveConflictsForBooking } from '@/lib/scheduling/leaveConflicts'
import { samePersonBookingIds } from '@/lib/bookings/bookingPeople'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import type { HolidayBooking } from '@/types'

/** Rulebook 1.41.0 §5: `clash_replace` — the day books and its overlapping bookings are replaced (one batch). */
export type DayBookingState = 'free' | 'clash_pending' | 'clash_accepted' | 'clash_replace' | 'removed'

export type DraftBookingPerson = {
  personId: string
  kind: SchedulablePersonKind
  name: string
  email: string
  badge: string
  dayStates: Record<string, DayBookingState>
  clashByDay: Record<string, OperativeBookingClash[]>
  /** Rulebook 1.16.0: annual leave on that day (`bookingLeaveConflicts`); the day waits for a tick or ✕ like a clash. */
  leaveByDay?: Record<string, BookingLeaveConflict>
  /** Rulebook 1.41.0 §5: on a `clash_replace` day, the overlapping bookings Replace removes with the new booking. */
  replaceByDay?: Record<string, BookingReplaceRef[]>
  /** The bookings (ids in lower case) the booker was asked about when they gave the day its ✓. */
  acceptedByDay?: Record<string, string[]>
}

export type WizardStep = 'dates' | 'pick-person' | 'review'

function emailKey(value: string | undefined): string {
  return (value || '').trim().toLowerCase()
}

function projectLabel(projectId: string, projects: Project[]): string {
  const project = projects.find((p) => normalizeDocumentId(p.id) === normalizeDocumentId(projectId))
  if (!project) return ORPHAN_BOOKING_LABEL
  return `${project.jobNumber} ${project.siteName}`.trim()
}

function linkedUserForPerson(person: SchedulablePerson, users: User[]): User | undefined {
  const email = emailKey(person.email)
  if (!email) return undefined
  return users.find((user) => emailKey(user.email) === email)
}

function linkedOperativeForPerson(person: SchedulablePerson, operatives: Operative[]): Operative | undefined {
  if (person.kind === 'operative') {
    return operatives.find((operative) => operative.id === person.id)
  }
  const email = emailKey(person.email)
  if (!email) return undefined
  return operatives.find((operative) => emailKey(operative.email) === email)
}

/** Rulebook 1.23.0 §5 `bookingRequestClashIds` over the person's manager schedule bookings, on the booked day's hours. */
function detectManagerDayClashes({
  userId,
  slot,
  managerSiteBookings,
  projects,
  day,
  timeZone,
  personIds,
}: {
  userId: string
  /** Lower-cased ids the person goes by (review 1.41 #6); the manager's own id when not given. */
  personIds?: ReadonlySet<string>
  slot: ScheduleDateSlot
  managerSiteBookings: ManagerSiteBooking[]
  projects: Project[]
  currentProjectId?: string
  day: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string
}): OperativeBookingClash[] {
  const firestoreSlot = slotToFirestore(slot)
  const ids = new Set(personIds ?? [])
  ids.add(normalizeDocumentId(userId))
  const own = managerSiteBookings.filter((existing) => ids.has(normalizeDocumentId(existing.userId)))
  const byId = new Map(own.map((existing) => [existing.id, existing]))
  const clashIds = bookingRequestClashIds({
    request: {
      dayKey: calendarDayKey(slot.date),
      timeSlot: firestoreSlot.timeSlot,
      workStartTime: firestoreSlot.workStartTime ?? null,
      workEndTime: firestoreSlot.workEndTime ?? null,
    },
    existing: own.map((existing) => ({
      id: existing.id,
      dayKey: orgDayKey(new Date(existing.date), timeZone),
      timeSlot: String(existing.timeSlot ?? ''),
      workStartTime: clockText(existing.workStartTime),
      workEndTime: clockText(existing.workEndTime),
    })),
    day,
  })

  return clashIds.flatMap((id) => {
    const existing = byId.get(id)
    if (!existing) return []
    return [
      {
        operativeId: userId,
        operativeName: '',
        date: organizationMidnightOfCalendarDate(slot.date, timeZone),
        newTimeSlot: firestoreSlot.timeSlot,
        existingBookingId: existing.id,
        existingProjectId: existing.locationId || '',
        existingTimeSlot: existing.timeSlot,
        existingProjectLabel: existing.locationId ? projectLabel(existing.locationId, projects) : 'Another booking',
        existingCollection: 'managerSiteBookings' as const,
      },
    ]
  })
}

export function buildDraftPersonDayStates({
  person,
  slots,
  bookings,
  managerSiteBookings,
  operatives,
  users = [],
  projects,
  currentProjectId,
  holidays = [],
  payrollPolicy = null,
  timeZone = null,
}: {
  person: SchedulablePerson
  slots: ScheduleDateSlot[]
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  operatives: Operative[]
  users?: User[]
  projects: Project[]
  currentProjectId: string
  /** Rulebook 1.16.0: annual leave, listed beside double bookings (`bookingLeaveConflicts`). */
  holidays?: HolidayBooking[]
  /**
   * Rulebook 1.23.0: the organisation's working-hours state (or one policy). Clashes and leave are read under the
   * hours in effect on each booked day, never today's.
   */
  payrollPolicy?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  timeZone?: string | null
}): DraftBookingPerson {
  const dayStates: Record<string, DayBookingState> = {}
  const clashByDay: Record<string, OperativeBookingClash[]> = {}
  const leaveByDay: Record<string, BookingLeaveConflict> = {}
  const linkedUser = linkedUserForPerson(person, users)
  const linkedOperative = linkedOperativeForPerson(person, operatives)
  const managerUserId = person.kind === 'manager' ? person.id : linkedUser?.id
  const operativeId = person.kind === 'operative' ? person.id : linkedOperative?.id

  for (const slot of slots) {
    const key = slotKey(slot.date)
    const clashes: OperativeBookingClash[] = []

    if (operativeId) {
      clashes.push(
        ...detectOperativeClashes({
          operativeIds: [operativeId],
          slots: [slot],
          bookings,
          operatives,
          projects,
          users,
          day: payrollPolicy,
          timeZone: timeZone ?? undefined,
        }).map((clash) => ({ ...clash, operativeName: person.name }))
      )
    }

    if (managerUserId) {
      clashes.push(
        ...detectManagerDayClashes({
          userId: managerUserId,
          personIds: samePersonBookingIds(managerUserId, users, operatives),
          slot,
          managerSiteBookings,
          projects,
          currentProjectId,
          day: payrollPolicy,
          timeZone: timeZone ?? undefined,
        }).map((clash) => ({ ...clash, operativeName: person.name }))
      )
    }

    const firestoreSlot = slotToFirestore(slot)
    // Rulebook 1.133.0 `leaveCheckPersonForBooking` (row 6 / P76): a row linked to the person's account counts too.
    const linkedLeavePerson = leaveCheckPersonForBookingId(operativeId ?? managerUserId ?? person.id, person.name, users, operatives)
    const leaveOperativeIds = Array.from(new Set([...(operativeId ? [operativeId] : []), ...(linkedLeavePerson.operativeIds ?? [])]))
    const [leave] = leaveConflictsForBooking({
      people: [{ id: person.id, userId: managerUserId ?? linkedLeavePerson.userId ?? null, operativeIds: leaveOperativeIds, email: person.email }],
      dayKeys: [calendarDayKey(slot.date)],
      holidays,
      users,
      payrollPolicy,
      timeZone,
      timeSlot: firestoreSlot.timeSlot,
      workStartTime: firestoreSlot.workStartTime ?? null,
      workEndTime: firestoreSlot.workEndTime ?? null,
    })
    if (leave) leaveByDay[key] = leave

    if (clashes.length > 0 || leave) {
      dayStates[key] = 'clash_pending'
      if (clashes.length > 0) clashByDay[key] = clashes
    } else {
      dayStates[key] = 'free'
    }
  }

  return {
    personId: person.id,
    kind: person.kind,
    name: person.name,
    email: person.email,
    badge: person.badge,
    dayStates,
    clashByDay,
    leaveByDay,
  }
}

export function personHasPendingClashes(person: DraftBookingPerson): boolean {
  return Object.values(person.dayStates).some((s) => s === 'clash_pending')
}

export function personHasBookableDays(person: DraftBookingPerson): boolean {
  return Object.values(person.dayStates).some((s) => dayStateBooks(s))
}

/** The day is booked: free, ✓ book anyway, or (1.41.0) Replace. */
export function dayStateBooks(state: DayBookingState | undefined): boolean {
  return state === 'free' || state === 'clash_accepted' || state === 'clash_replace'
}

export function personHasAcceptedClashes(person: DraftBookingPerson): boolean {
  return Object.values(person.dayStates).some((s) => s === 'clash_accepted' || s === 'clash_replace')
}

export function draftPersonNeedsWarning(person: DraftBookingPerson): boolean {
  return personHasPendingClashes(person) || personHasAcceptedClashes(person)
}

export function isExactDuplicateManagerBooking(
  managerSiteBookings: ManagerSiteBooking[],
  locationId: string,
  userId: string,
  slot: ScheduleDateSlot,
  options: { isBreakRemoved?: boolean; otMultiplierOverride?: number | null; timeZone?: string } = {}
): boolean {
  // Rulebook 1.20.2 / 1.53.0: the same booking is `isSameBookingRequest` (ids without case, canonical slot, clock minutes).
  const firestoreSlot = slotToFirestore(slot)
  const zone = organizationZoneOr(options.timeZone)
  return managerSiteBookings.some((booking) =>
    isSameBookingRequest(managerBookingIdentityInput(booking, zone), {
      personId: userId,
      dayKey: calendarDayKey(slot.date),
      timeSlot: firestoreSlot.timeSlot,
      locationType: booking.locationType,
      locationId,
      customLocationName: booking.customLocationName ?? null,
      workStartTime: firestoreSlot.workStartTime ?? null,
      workEndTime: firestoreSlot.workEndTime ?? null,
      isBreakRemoved: options.isBreakRemoved === true,
      otMultiplierOverride: options.otMultiplierOverride ?? null,
    })
  )
}

function withoutReplace(person: DraftBookingPerson, dateKey: string): Record<string, BookingReplaceRef[]> | undefined {
  if (!person.replaceByDay?.[dateKey]) return person.replaceByDay
  const next = { ...person.replaceByDay }
  delete next[dateKey]
  return next
}

const clashIds = (person: DraftBookingPerson, dateKey: string) =>
  (person.clashByDay[dateKey] || []).map((clash) => clash.existingBookingId.toLowerCase())

export function acceptDayClash(person: DraftBookingPerson, dateKey: string): DraftBookingPerson {
  return {
    ...person,
    dayStates: { ...person.dayStates, [dateKey]: 'clash_accepted' },
    acceptedByDay: { ...(person.acceptedByDay ?? {}), [dateKey]: clashIds(person, dateKey) },
    replaceByDay: withoutReplace(person, dateKey),
  }
}

export function removeDayFromPerson(person: DraftBookingPerson, dateKey: string): DraftBookingPerson {
  return {
    ...person,
    dayStates: { ...person.dayStates, [dateKey]: 'removed' },
    replaceByDay: withoutReplace(person, dateKey),
  }
}

/** Rulebook 1.41.0 §5: book the day and replace its overlapping bookings (`refs` from `bookingReplaceOffer`). */
export function replaceDayClash(person: DraftBookingPerson, dateKey: string, refs: ReadonlyArray<BookingReplaceRef>): DraftBookingPerson {
  if (refs.length === 0) return person
  return {
    ...person,
    dayStates: { ...person.dayStates, [dateKey]: 'clash_replace' },
    replaceByDay: { ...(person.replaceByDay ?? {}), [dateKey]: [...refs] },
  }
}

export function formatDayStateLabel(date: Date, state: DayBookingState): string {
  const label = format(date, 'EEE d MMM')
  if (state === 'removed') return `${label} (removed)`
  return label
}

export function slotsForPerson(
  person: DraftBookingPerson,
  slots: ScheduleDateSlot[]
): ScheduleDateSlot[] {
  return slots.filter((slot) => {
    return dayStateBooks(person.dayStates[slotKey(slot.date)])
  })
}

export function allDraftPeopleResolved(people: DraftBookingPerson[]): boolean {
  if (people.length === 0) return false
  return people.every((p) => !personHasPendingClashes(p) && personHasBookableDays(p))
}

/**
 * Owner (3 Nov): going back to the dates step and changing the dates keeps the people already chosen. Rebuilding a
 * person for the new dates recomputes every day's clashes; a ✓ (book anyway) or ✕ (drop) the booker already gave on a
 * day that is still in the request and still clashes is kept. New days and days that no longer clash start fresh.
 */
export function carryDayDecisions(previous: DraftBookingPerson, rebuilt: DraftBookingPerson): DraftBookingPerson {
  const dayStates = { ...rebuilt.dayStates }
  const replaceByDay: Record<string, BookingReplaceRef[]> = {}
  for (const [key, state] of Object.entries(rebuilt.dayStates)) {
    const before = previous.dayStates[key]
    if (state === 'clash_pending' && (before === 'clash_accepted' || before === 'removed')) dayStates[key] = before
    // 1.41.0: a Replace is kept only while the day still clashes with exactly the bookings it would remove.
    const refs = previous.replaceByDay?.[key]
    if (state === 'clash_pending' && before === 'clash_replace' && refs?.length) {
      const clashBookingIds = clashIds(rebuilt, key)
      if (bookingConflictAnswerHolds({ value: 'replace', answeredFor: refs.map((ref) => ref.bookingId), clashBookingIds })) {
        dayStates[key] = 'clash_replace'
        replaceByDay[key] = refs
      }
    }
  }
  return { ...rebuilt, dayStates, ...(Object.keys(replaceByDay).length ? { replaceByDay } : {}) }
}

/**
 * The same days read again because the bookings changed while the form is open (a colleague's booking, or an earlier day's
 * bookings coming in). What was answered stays, and a day dropped with ✕ stays dropped when its clash goes; a day that
 * now overlaps a booking nobody was asked about waits for an answer. When that booking goes again (this form's own, for a
 * moment, when the server refuses it), the ✓ given for the others counts as before.
 */
export function carryDayDecisionsOverNewBookings(previous: DraftBookingPerson, rebuilt: DraftBookingPerson): DraftBookingPerson {
  const carried = carryDayDecisions(previous, rebuilt)
  const dayStates = { ...carried.dayStates }
  const acceptedByDay: Record<string, string[]> = {}
  for (const key of Object.keys(dayStates)) {
    const before = previous.dayStates[key]
    if (before === 'removed') dayStates[key] = 'removed'
    const accepted = before === 'clash_accepted' || before === 'clash_pending'
      ? previous.acceptedByDay?.[key] ?? (before === 'clash_accepted' ? clashIds(previous, key) : undefined)
      : undefined
    if (!accepted) continue
    acceptedByDay[key] = accepted
    if (dayStates[key] !== 'clash_accepted' && dayStates[key] !== 'clash_pending') continue
    const holds = bookingConflictAnswerHolds({ value: 'confirm', answeredFor: accepted, clashBookingIds: clashIds(rebuilt, key) })
    dayStates[key] = holds ? 'clash_accepted' : 'clash_pending'
  }
  return { ...carried, dayStates, ...(Object.keys(acceptedByDay).length ? { acceptedByDay } : {}) }
}

/** Days this page has saved itself (rulebook §37, 1.199.0): done, so their own booking is no question. */
export function savedDaysAreDone(person: DraftBookingPerson, savedDayKeys: ReadonlyArray<string>): DraftBookingPerson {
  if (savedDayKeys.length === 0) return person
  const done = new Set(savedDayKeys)
  const others = <T>(byDay: Record<string, T> | undefined) => Object.fromEntries(Object.entries(byDay ?? {}).filter(([key]) => !done.has(key)))
  return {
    ...person,
    dayStates: { ...person.dayStates, ...Object.fromEntries(savedDayKeys.map((key) => [key, 'free' as const])) },
    clashByDay: others(person.clashByDay),
    leaveByDay: others(person.leaveByDay),
  }
}

/** A person stays in the request while any day is bookable or still waiting for ✓ / ✕. */
export function draftPersonStillListed(person: DraftBookingPerson): boolean {
  return personHasBookableDays(person) || personHasPendingClashes(person)
}

/**
 * Review 1.41 #10 (re-review #2): one Replace choice per day, but an overnight booking can overlap two selected days.
 * The replaces of a day that are not yet done — a booking already replaced by an earlier day's save is left out, so a
 * later batch never deletes it twice. Pure: the caller marks a booking done (`markReplaced`) only after its save
 * succeeded, so a refused or skipped day leaves it for the next day to replace.
 */
export function replacesNotYetTaken(
  replaces: ReadonlyArray<BookingReplaceRef> | null | undefined,
  alreadyReplaced: ReadonlySet<string>
): BookingReplaceRef[] | undefined {
  if (!replaces || replaces.length === 0) return undefined
  const kept = replaces.filter((ref) => !alreadyReplaced.has(replaceKey(ref)))
  return kept.length > 0 ? kept : undefined
}

/** Records `replaces` as done once their save succeeded (lower-cased `collection/bookingId`). */
export function markReplaced(replaces: ReadonlyArray<BookingReplaceRef> | null | undefined, alreadyReplaced: Set<string>): void {
  for (const ref of replaces ?? []) alreadyReplaced.add(replaceKey(ref))
}

function replaceKey(ref: BookingReplaceRef): string {
  return `${ref.collection}/${ref.bookingId}`.toLowerCase()
}
