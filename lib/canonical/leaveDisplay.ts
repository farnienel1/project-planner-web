/**
 * Rulebook 1.144.0 §9 (P20): annual leave as the apps show it — a person's own rows, who on the team is away soon,
 * who else is off beside a request, what a calendar day is coloured, and the Team list's search, trade and order.
 *
 * `teamLeaveSoon`, `leaveAlsoOff` and `leaveRecordColour` are the iPhone's, for the phones; web does not call them.
 * Each app had its own copy (iOS `HolidayView`; web `PersonalLeave`, `LeaveDayCalendar`,
 * `OperativeAnnualLeaveManagement`). Display only: nothing here decides leave, and days are always the rulebook's leave
 * days (`leaveRecordDayKeys`: a multi-day record skips weekends and the bank holidays given).
 */
import { zoneOrLondon } from './dayKeys'
import { dayKeyInZone, addDaysInZone, dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { englishDayKeyText } from './englishText'
import { leaveDayKind, type LeaveCalendarRecord, type LeaveDayKind } from './leaveCalendar'
import { leaveAllowanceDaysText } from './leaveRequestCheck'
import {
  holidayCancellationRequested,
  leaveDaysInRange,
  leaveRecordDayKeys,
  lineManagerIds,
  normalizeHolidayStatus,
  normalizeHolidayTimeSlot,
  type LeaveRequester,
} from './leaveRequests'
import { idKey, personIdSet, type PersonRosterRow } from './personIds'

/** One leave record as `parseHolidayDocument` returns it (a stored record's cancellation fields are read too). */
export type LeaveDisplayRecord = LeaveCalendarRecord & {
  id: string
  userId?: string | null
  operativeId?: string | null
  cancellationRequested?: unknown
  cancellationRequestedAt?: unknown
  cancellationRequestedByUserId?: unknown
  /** The stored start instant, when the app has it: orders two records that start on one day. */
  startMs?: number | null
}

export type LeaveRowStatus = 'cancelling' | 'approved' | 'pending' | 'rejected'
export type LeaveRowTone = 'amber' | 'green' | 'red'

export const LEAVE_ROW_STATUS_LABELS: Readonly<Record<LeaveRowStatus, string>> = {
  cancelling: 'Cancellation pending',
  approved: 'Approved',
  pending: 'Awaiting approval',
  rejected: 'Declined',
}

/** A record's status word and colour; a cancellation waiting for an answer comes first. */
export function leaveRowStatus(
  record: Pick<LeaveDisplayRecord, 'status' | 'cancellationRequested' | 'cancellationRequestedAt' | 'cancellationRequestedByUserId'>
): { status: LeaveRowStatus; text: string; tone: LeaveRowTone } {
  const status: LeaveRowStatus = holidayCancellationRequested(record) ? 'cancelling' : normalizeHolidayStatus(record.status)
  const tone = status === 'approved' ? 'green' : status === 'rejected' ? 'red' : 'amber'
  return { status, text: LEAVE_ROW_STATUS_LABELS[status], tone }
}

/** "1 day", "0.5 days", "3 days". */
export function leaveDaysText(days: number): string {
  return `${leaveAllowanceDaysText(days)} ${Math.abs(days - 1) < 0.0001 ? 'day' : 'days'}`
}

/** A record's last day: its end day, or its start day when the end is missing or before it. */
export function leaveLastDayKey(record: LeaveCalendarRecord): string {
  return record.endDayKey && record.endDayKey >= record.startDayKey ? record.endDayKey : record.startDayKey
}

/** A record's days: "Mon 8 Dec", or "Mon 8 Dec – Fri 12 Dec". */
export function leaveSpanText(record: LeaveCalendarRecord): string {
  const from = englishDayKeyText(record.startDayKey, 'shortWeekdayDayShortMonth')
  const end = leaveLastDayKey(record)
  return end === record.startDayKey ? from : `${from} – ${englishDayKeyText(end, 'shortWeekdayDayShortMonth')}`
}

export const LEAVE_SLOT_WORDS = { 'FULL DAY': 'Full day', AM: 'AM', PM: 'PM' } as const

export type LeavePersonRow = {
  id: string
  /** `spanText`, with the leave days it uses when it is more than one day ("Mon 8 Dec – Fri 12 Dec · 5 days"). */
  title: string
  spanText: string
  days: number
  /** "Full day", "AM" or "PM". */
  slotText: string
  status: LeaveRowStatus
  statusText: string
  tone: LeaveRowTone
}

/** One record as a row: its days, slot and status words. */
export function leavePersonRow(record: LeaveDisplayRecord, timeZone: string, nonWorking: readonly string[] | null | undefined): LeavePersonRow {
  const { status, text, tone } = leaveRowStatus(record)
  const spanText = leaveSpanText(record)
  const end = leaveLastDayKey(record)
  const days = leaveDaysInRange(record, { startDayKey: record.startDayKey, endDayKey: end }, timeZone, nonWorking)
  return {
    id: record.id,
    title: end === record.startDayKey ? spanText : `${spanText} · ${leaveDaysText(days)}`,
    spanText,
    days,
    slotText: LEAVE_SLOT_WORDS[normalizeHolidayTimeSlot(record.timeSlot)],
    status,
    statusText: text,
    tone,
  }
}

/** By start day, earliest first (`startMs` only parts records that start on the same day; `parseHolidayDocument` gives none). */
const byStart = (a: LeaveDisplayRecord, b: LeaveDisplayRecord): number =>
  a.startDayKey < b.startDayKey ? -1 : a.startDayKey > b.startDayKey ? 1 : (a.startMs ?? 0) - (b.startMs ?? 0)

/**
 * The lists on a person's own leave page. `records` are that person's (`leaveRecordsForAccount`). One row per record,
 * never several joined because their days run on (owner, 23 Dec): each can then be cancelled on its own.
 *
 * - `upcoming`: not declined and not over before today, earliest first; `months` is the same rows under each start
 *   month with the days in it ("December 2026", "3 days").
 * - `requests`: waiting for an answer — pending, or a cancellation asked for — whatever the dates, newest
 *   first: the latest start on top (as the iPhone; two on one day keep the later stored start, then the given order).
 * - `declined`: declined and not over before today, earliest first.
 */
export function leaveRowsForPerson(input: {
  records: readonly LeaveDisplayRecord[]
  todayDayKey: string
  timeZone?: string | null
  nonWorkingDayKeys?: readonly string[] | null
}): {
  upcoming: LeavePersonRow[]
  requests: LeavePersonRow[]
  declined: LeavePersonRow[]
  months: Array<{ monthKey: string; label: string; days: number; daysText: string; rowIds: string[] }>
} {
  const zone = zoneOrLondon(input.timeZone)
  const row = (record: LeaveDisplayRecord) => leavePersonRow(record, zone, input.nonWorkingDayKeys)
  const current = input.records
    .filter((record) => leaveLastDayKey(record) >= input.todayDayKey)
    .sort(byStart)
  const upcomingRecords = current.filter((record) => normalizeHolidayStatus(record.status) !== 'rejected')
  const upcoming = upcomingRecords.map(row)
  const months: ReturnType<typeof leaveRowsForPerson>['months'] = []
  upcomingRecords.forEach((record, index) => {
    const monthKey = record.startDayKey.slice(0, 7)
    let month = months.find((entry) => entry.monthKey === monthKey)
    if (!month) {
      // "1 December 2026" without its day.
      const label = englishDayKeyText(`${monthKey}-01`, 'dayMonthYear').replace(/^\d+ /, '')
      month = { monthKey, label, days: 0, daysText: '', rowIds: [] }
      months.push(month)
    }
    month.days += upcoming[index].days
    month.daysText = leaveDaysText(month.days)
    month.rowIds.push(record.id)
  })
  return {
    upcoming,
    requests: input.records
      .filter((record) => normalizeHolidayStatus(record.status) === 'pending' || holidayCancellationRequested(record))
      .sort((a, b) => byStart(b, a))
      .map(row),
    declined: current.filter((record) => normalizeHolidayStatus(record.status) === 'rejected').map(row),
    months,
  }
}

/** A person on the Team list (`annualLeaveTeamPeople`) with the ids their leave may be filed under. */
export type LeaveTeamPerson = PersonRosterRow & {
  name?: string | null
  userId?: string | null
  operativeId?: string | null
  /** Every id their leave may be filed under (`leaveRecordsForAccount`), when the app has worked it out. */
  leaveIds?: readonly string[] | null
}

function leaveIdsOf(person: LeaveTeamPerson, roster: readonly PersonRosterRow[]): Set<string> {
  const ids = [...personIdSet(person, roster), person.userId, person.operativeId, person.email, ...(person.leaveIds ?? [])]
  return new Set(ids.map(idKey).filter(Boolean))
}

function isTheirs(record: LeaveDisplayRecord, ids: ReadonlySet<string>): boolean {
  return ids.has(idKey(record.userId)) || ids.has(idKey(record.operativeId))
}

/** "Away soon" looks from today to this many days ahead, both included. */
export const TEAM_LEAVE_SOON_DAYS = 14

/**
 * Who on the Team list is away today and in the next 14 days (today included): approved leave on a leave day
 * (`leaveDayKind`; a cancellation still waiting counts, a pending request does not). Each person once, in list order.
 */
export function teamLeaveSoon(input: {
  records: readonly LeaveDisplayRecord[]
  people: readonly LeaveTeamPerson[]
  todayDayKey: string
  timeZone?: string | null
  nonWorkingDayKeys?: readonly string[] | null
  roster?: readonly PersonRosterRow[] | null
}): { awayTodayIds: string[]; soonIds: string[]; awayTodayCount: number; soonCount: number; soonText: string } {
  const zone = zoneOrLondon(input.timeZone)
  const today = dateFromDayKeyInZone(input.todayDayKey, zone)
  const window = Array.from({ length: TEAM_LEAVE_SOON_DAYS + 1 }, (_, day) => dayKeyInZone(addDaysInZone(today, day, zone), zone))
  const roster = input.roster ?? []
  const awayTodayIds: string[] = []
  const soonIds: string[] = []
  for (const person of input.people) {
    const ids = leaveIdsOf(person, roster)
    const own = input.records.filter((record) => isTheirs(record, ids))
    if (own.length === 0) continue
    const away = (dayKey: string) => {
      const { kind } = leaveDayKind(own.filter((record) => normalizeHolidayStatus(record.status) === 'approved'), dayKey, zone, input.nonWorkingDayKeys)
      return kind !== 'none'
    }
    if (away(input.todayDayKey)) awayTodayIds.push(person.id)
    if (window.some(away)) soonIds.push(person.id)
  }
  return { awayTodayIds, soonIds, awayTodayCount: awayTodayIds.length, soonCount: soonIds.length, soonText: `${soonIds.length} soon` }
}

/**
 * "Also off: …" beside a leave request: the names of the other people who share a line manager with the person asking
 * and have approved leave on one of the same leave days, by name. Nobody for a request to cancel leave.
 */
export function leaveAlsoOff(input: {
  record: LeaveDisplayRecord
  teamRecords: readonly LeaveDisplayRecord[]
  people: ReadonlyArray<LeaveTeamPerson & LeaveRequester>
  roster?: readonly PersonRosterRow[] | null
  timeZone?: string | null
  nonWorkingDayKeys?: readonly string[] | null
}): { names: string[]; text: string } {
  const none = { names: [], text: '' }
  if (holidayCancellationRequested(input.record)) return none
  const zone = zoneOrLondon(input.timeZone)
  const roster = input.roster ?? []
  const managersOf = (person: LeaveRequester) => new Set(lineManagerIds(person, roster).map(idKey))
  const people = input.people.map((person) => ({ person, ids: leaveIdsOf(person, roster) }))
  const requester = people.find(({ ids }) => isTheirs(input.record, ids))
  if (!requester) return none
  const requesterManagers = managersOf(requester.person)
  const days = new Set(leaveRecordDayKeys(input.record, zone, input.nonWorkingDayKeys))
  const names = people
    .filter(({ person, ids }) => person !== requester.person && !isTheirs(input.record, ids) && [...managersOf(person)].some((id) => requesterManagers.has(id)))
    .filter(({ ids }) =>
      input.teamRecords.some(
        (record) =>
          normalizeHolidayStatus(record.status) === 'approved' &&
          isTheirs(record, ids) &&
          leaveRecordDayKeys(record, zone, input.nonWorkingDayKeys).some((key) => days.has(key))
      )
    )
    .map(({ person }) => String(person.name ?? '').trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return { names, text: names.length > 0 ? `Also off: ${names.join(', ')}` : '' }
}

/** What a calendar day is coloured; each app maps the key to its own colours (§9: green approved, amber pending). */
export type LeaveCalendarColour =
  | 'outside'
  | 'selected'
  | 'teamOne'
  | 'teamOnePending'
  | 'teamMany'
  | 'teamManyPending'
  | 'bankHoliday'
  | 'approvedFull'
  | 'approvedHalf'
  | 'pending'
  | 'weekend'
  | 'none'

/**
 * One colour key per day, first match wins: a day of another month; a chosen day; on the Team calendar the number of
 * people on leave (one, or two and more, `teamPending` when any of it is waiting); a bank holiday; the person's own
 * leave that day (`leaveDayKind`); a weekend. Leave `teamCount` out on a person's own calendar.
 */
export function leaveCalendarDayColour(input: {
  kind?: LeaveDayKind | null
  teamCount?: number | null
  teamPending?: boolean | null
  bankHoliday?: boolean | null
  weekend?: boolean | null
  selected?: boolean | null
  inMonth?: boolean | null
}): LeaveCalendarColour {
  if (input.inMonth === false) return 'outside'
  if (input.selected) return 'selected'
  const count = input.teamCount ?? 0
  if (count >= 2) return input.teamPending ? 'teamManyPending' : 'teamMany'
  if (count === 1) return input.teamPending ? 'teamOnePending' : 'teamOne'
  if (input.bankHoliday) return 'bankHoliday'
  if (input.kind === 'approvedFull' || input.kind === 'approvedHalf') return input.kind
  if (input.kind === 'pendingFull' || input.kind === 'pendingHalf') return 'pending'
  return input.weekend ? 'weekend' : 'none'
}

/** One record's colour on its own days: approved (full or half), pending, or none when declined. */
export function leaveRecordColour(record: LeaveCalendarRecord): LeaveCalendarColour {
  return leaveCalendarDayColour({ kind: leaveDayKind([{ ...record, endDayKey: record.startDayKey }], record.startDayKey).kind })
}

/** A Team list row's words, as search, the trade choice and the order read them. */
export type AnnualLeaveTeamRow = {
  displayName: string
  subtitle: string
  tradeLabel: string
  firstNameSort: string
  surnameSort: string
}

export type AnnualLeaveTeamSort = 'firstName' | 'surname' | 'trade'

/** The trades offered above the Team list: each one once, A to Z. */
export function annualLeaveTeamTrades(people: ReadonlyArray<Pick<AnnualLeaveTeamRow, 'tradeLabel'>>): string[] {
  return Array.from(new Set(people.map((person) => person.tradeLabel).filter(Boolean))).sort()
}

/** The Team list in one order: first name, surname, or trade then name. */
export function annualLeaveTeamSorted<T extends AnnualLeaveTeamRow>(people: readonly T[], sort: AnnualLeaveTeamSort): T[] {
  const compare = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
  return [...people].sort((a, b) => {
    if (sort === 'firstName') return compare(a.firstNameSort, b.firstNameSort)
    if (sort === 'surname') return compare(a.surnameSort, b.surnameSort)
    return compare(a.tradeLabel, b.tradeLabel) || compare(a.displayName, b.displayName)
  })
}

/** The Team list for a search (name, the line under it, or trade; any part, without case), a trade and an order. */
export function annualLeaveTeamFilter<T extends AnnualLeaveTeamRow>(input: {
  people: readonly T[]
  search?: string | null
  trade?: string | null
  sort: AnnualLeaveTeamSort
}): T[] {
  const query = String(input.search ?? '').trim().toLowerCase()
  const rows = input.people.filter(
    (person) =>
      (!input.trade || person.tradeLabel === input.trade) &&
      (!query || [person.displayName, person.subtitle, person.tradeLabel].some((value) => value.toLowerCase().includes(query)))
  )
  return annualLeaveTeamSorted(rows, input.sort)
}
