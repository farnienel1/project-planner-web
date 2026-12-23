/**
 * Rulebook §9 (P482, P20): the annual leave lists as the iPhone lays them out, for the phones — My leave's "Upcoming
 * leave" and "Your requests", the lists on one person's leave page, the figures at the top of Team, "Remaining after"
 * on a request card, and the name, line and trade on a Team row.
 *
 * The rows are `leaveRowsForPerson`'s (one wording for days, spans and slots). Web's My leave shows one row per record
 * and calls `leaveRowsForPerson` directly; whether back-to-back records are joined on every app is still an owner
 * question (23 Dec), so the two layouts sit side by side. Display only: nothing here decides leave.
 */
import { leaveDaysText, leaveLastDayKey, leavePersonRow, type AnnualLeaveTeamRow, type LeaveDisplayRecord, type LeavePersonRow } from './leaveDisplay'
import { zoneOrLondon } from './dayKeys'
import { addCalendarDayKeys } from './dueDates'
import { ghostBadgeLabel } from './ghostOperatives'
import { leaveAllowanceDaysText } from './leaveRequestCheck'
import { leaveDecisionNoteText, ownLeaveRowAction, type OwnLeaveRowAction } from './leaveDecisions'
import { holidayCancellationRequested, normalizeHolidayStatus, normalizeHolidayTimeSlot } from './leaveRequests'
import { personSignatureName } from './timesheetNotices'

// MARK: - My leave

/** The iPhone's status words, which differ from `LEAVE_ROW_STATUS_LABELS` (web's) until the owner picks one set. */
export const LEAVE_PHONE_STATUS_LABELS = {
  cancelling: 'Cancellation requested',
  approved: 'Approved',
  pending: 'Pending approval',
  rejected: 'Rejected',
} as const

export const LEAVE_CANCELLATION_WAITING_TEXT = 'Cancellation pending manager approval'

export const LEAVE_PHONE_LIST_COPY = {
  upcoming: {
    title: 'Upcoming leave',
    note: '',
    emptyText: 'Approved and pending leave from today onwards will show here, grouped by the days you booked.',
  },
  requests: {
    title: 'Your requests',
    note: 'These are waiting on your line manager, including cancellations.',
    emptyText: 'Nothing is waiting on a decision. New requests and cancellation requests will appear here.',
  },
  booked: { title: 'Booked annual leave', note: '', emptyText: 'No booked annual leave.' },
  pending: { title: 'Pending requests', note: '', emptyText: 'No pending requests.' },
  upcomingBooked: {
    title: 'Upcoming booked annual leave',
    note: '',
    emptyText: 'No upcoming approved leave for this person.',
  },
} as const

export type LeavePhoneRecord = LeaveDisplayRecord & { decisionNote?: unknown }

export type LeavePhoneRow = {
  /** The first record; the row's button, note and "Pending sync" are this record's. */
  id: string
  /** Every record the row stands for, earliest first. */
  recordIds: string[]
  /** "Mon 8 Dec", "Mon 8 Dec · AM", "Mon 8 Dec – Fri 12 Dec · 5 days". */
  title: string
  days: number
  /** "Full day", "AM" or "PM". */
  slotText: string
  status: LeavePersonRow['status']
  statusText: string
  /** The stored status's colour: approved leave stays green while its cancellation waits. */
  tone: 'green' | 'amber' | 'red'
  /** What the row's button does (`ownLeaveRowAction`); `none` hides it. Always `none` outside `upcoming`. */
  action: OwnLeaveRowAction
  /** "Remove", "Request cancellation", or ''. */
  actionText: string
  /** `LEAVE_CANCELLATION_WAITING_TEXT` on approved leave whose cancellation waits and that has no button, else ''. */
  waitingText: string
  /** "Manager note: …" (`leaveDecisionNoteText`), or ''. */
  noteText: string
}

export type LeavePhoneList = { title: string; note: string; emptyText: string; rows: LeavePhoneRow[] }

const byStart = (a: LeaveDisplayRecord, b: LeaveDisplayRecord) =>
  a.startDayKey < b.startDayKey ? -1 : a.startDayKey > b.startDayKey ? 1 : (a.startMs ?? 0) - (b.startMs ?? 0)
const newestFirst = (a: LeaveDisplayRecord, b: LeaveDisplayRecord) => byStart(b, a)

/** `next` starts the day after `last` ends, with the same status, slot and cancellation answer. */
function followsOn(last: LeaveDisplayRecord, next: LeaveDisplayRecord): boolean {
  return (
    normalizeHolidayStatus(last.status) === normalizeHolidayStatus(next.status) &&
    normalizeHolidayTimeSlot(last.timeSlot) === normalizeHolidayTimeSlot(next.timeSlot) &&
    holidayCancellationRequested(last) === holidayCancellationRequested(next) &&
    addCalendarDayKeys(leaveLastDayKey(last), 1) === next.startDayKey
  )
}

function phoneRow(
  records: readonly LeavePhoneRecord[],
  timeZone: string,
  nonWorking: readonly string[] | null | undefined,
  own: { selfBooks: boolean; todayDayKey: string } | null
): LeavePhoneRow {
  const first = records[0]
  const row = leavePersonRow(first, timeZone, nonWorking)
  const days = records.reduce((sum, record) => sum + leavePersonRow(record, timeZone, nonWorking).days, 0)
  const slot = normalizeHolidayTimeSlot(first.timeSlot)
  const oneDay = records.length === 1 && leaveLastDayKey(first) === first.startDayKey
  let title = row.title
  if (records.length > 1) {
    const spanText = leavePersonRow({ ...first, endDayKey: leaveLastDayKey(records[records.length - 1]) }, timeZone, nonWorking).spanText
    title = `${spanText} · ${leaveDaysText(days)}`
  }
  if (slot !== 'FULL DAY' && (oneDay || records.length > 1)) title = `${title} · ${row.slotText}`
  const stored = normalizeHolidayStatus(first.status)
  const action: OwnLeaveRowAction = own ? ownLeaveRowAction(first, own) : 'none'
  return {
    id: first.id,
    recordIds: records.map((record) => record.id),
    title,
    days,
    slotText: row.slotText,
    status: row.status,
    statusText: LEAVE_PHONE_STATUS_LABELS[row.status],
    tone: stored === 'approved' ? 'green' : stored === 'rejected' ? 'red' : 'amber',
    action,
    actionText: action === 'none' ? '' : action === 'remove' ? 'Remove' : 'Request cancellation',
    waitingText: action === 'none' && stored === 'approved' && holidayCancellationRequested(first) ? LEAVE_CANCELLATION_WAITING_TEXT : '',
    noteText: leaveDecisionNoteText(first.decisionNote),
  }
}

type LeavePhoneListsInput = {
  /** The person's own records (`leaveRecordsForAccount`), read with `parseHolidayDocument`. */
  records: readonly LeavePhoneRecord[]
  todayDayKey: string
  timeZone?: string | null
  nonWorkingDayKeys?: readonly string[] | null
}

/**
 * My leave's two lists on a phone.
 *
 * - `upcoming`: not declined and not over before today, earliest first; records that follow straight on (same status,
 *   slot and cancellation answer, the next starting the day after the last ends) are one row, and its button acts on
 *   the first of them.
 * - `requests`: pending or with a cancellation asked, whatever the dates, and declined ones not over before today;
 *   latest start first, one row per record.
 */
export function leavePhoneLists(input: LeavePhoneListsInput & { selfBooks: boolean }): {
  upcoming: LeavePhoneList
  requests: LeavePhoneList
} {
  const zone = zoneOrLondon(input.timeZone)
  const own = { selfBooks: input.selfBooks === true, todayDayKey: input.todayDayKey }
  const over = (record: LeaveDisplayRecord) => leaveLastDayKey(record) < input.todayDayKey
  const rejected = (record: LeaveDisplayRecord) => normalizeHolidayStatus(record.status) === 'rejected'
  const spans: LeavePhoneRecord[][] = []
  for (const record of input.records.filter((entry) => !rejected(entry) && !over(entry)).sort(byStart)) {
    const span = spans[spans.length - 1]
    if (span && followsOn(span[span.length - 1], record)) span.push(record)
    else spans.push([record])
  }
  const requests = input.records
    .filter((record) => normalizeHolidayStatus(record.status) === 'pending' || holidayCancellationRequested(record) || (rejected(record) && !over(record)))
    .sort(newestFirst)
  return {
    upcoming: { ...LEAVE_PHONE_LIST_COPY.upcoming, rows: spans.map((span) => phoneRow(span, zone, input.nonWorkingDayKeys, own)) },
    requests: { ...LEAVE_PHONE_LIST_COPY.requests, rows: requests.map((record) => phoneRow([record], zone, input.nonWorkingDayKeys, null)) },
  }
}

/**
 * The lists on one person's leave page (Team, or an admin's page of them), one row per record: every approved record
 * and every pending one, latest start first; and the approved ones still to come with no cancellation asked, earliest
 * first. Whether a row may be removed is `canDecideLeave`, asked by the app.
 */
export function leavePersonPageLists(input: LeavePhoneListsInput): {
  booked: LeavePhoneList
  pending: LeavePhoneList
  upcomingBooked: LeavePhoneList
} {
  const zone = zoneOrLondon(input.timeZone)
  const rows = (records: readonly LeavePhoneRecord[]) => records.map((record) => phoneRow([record], zone, input.nonWorkingDayKeys, null))
  const withStatus = (status: string) => input.records.filter((record) => normalizeHolidayStatus(record.status) === status)
  return {
    booked: { ...LEAVE_PHONE_LIST_COPY.booked, rows: rows(withStatus('approved').sort(newestFirst)) },
    pending: { ...LEAVE_PHONE_LIST_COPY.pending, rows: rows(withStatus('pending').sort(newestFirst)) },
    upcomingBooked: {
      ...LEAVE_PHONE_LIST_COPY.upcomingBooked,
      rows: rows(
        withStatus('approved')
          .filter((record) => !holidayCancellationRequested(record) && leaveLastDayKey(record) >= input.todayDayKey)
          .sort(byStart)
      ),
    },
  }
}

// MARK: - Team

/**
 * The figures at the top of Team. `awayTodayCount` and `soonCount` are `teamLeaveSoon`'s; `requestsWaiting` the length
 * of `leaveDecisionQueue`; `peopleCount` the Team list's length (before search); `takenDays` each listed person's
 * `annualLeaveBalance` `taken` for the current leave year (null when they have no account or it has not loaded);
 * `leaveYearLabel` the organisation's (`leaveYearLabel`).
 */
export function teamLeaveHero(input: {
  awayTodayCount: number
  soonCount: number
  requestsWaiting: number
  peopleCount: number
  takenDays: ReadonlyArray<number | null | undefined>
  leaveYearLabel?: string | null
}): {
  eyebrow: string
  awayToday: string
  awayTodayLabel: string
  /** 0 to 1: the share of the team away today. */
  ringFraction: number
  soonText: string
  tiles: Array<{ key: 'requestsWaiting' | 'people' | 'daysBooked'; label: string; value: string }>
} {
  const booked = input.takenDays.reduce<number>((sum, days) => sum + (typeof days === 'number' && Number.isFinite(days) ? days : 0), 0)
  return {
    eyebrow: `TEAM · ${String(input.leaveYearLabel ?? '').trim() || 'This leave year'}`,
    awayToday: String(input.awayTodayCount),
    awayTodayLabel: 'Away today',
    ringFraction: input.peopleCount > 0 ? Math.min(1, input.awayTodayCount / input.peopleCount) : 0,
    soonText: `${input.soonCount} soon`,
    tiles: [
      { key: 'requestsWaiting', label: 'Requests waiting', value: String(input.requestsWaiting) },
      { key: 'people', label: 'People', value: String(input.peopleCount) },
      { key: 'daysBooked', label: 'Days booked', value: leaveAllowanceDaysText(booked) },
    ],
  }
}

/**
 * "Remaining after: 12 of 25" on a request card, from the person's `annualLeaveBalance`. `remaining` already takes
 * pending requests off, so approving one leaves it as it is; accepting a cancellation gives the record's days back.
 * '' when the person has no allowance or the balance is not known.
 */
export function leaveRemainingAfterText(input: {
  hasAllowance: boolean
  remaining: number | null | undefined
  allowance: number | null | undefined
  /** The record's leave days (`leaveDaysInRange`). */
  days: number
  cancellationRequested: boolean
}): string {
  if (!input.hasAllowance || typeof input.remaining !== 'number' || typeof input.allowance !== 'number') return ''
  const after = input.cancellationRequested ? input.remaining + input.days : input.remaining
  return `Remaining after: ${leaveAllowanceDaysText(after)} of ${leaveAllowanceDaysText(input.allowance)}`
}

type TeamRowUser = {
  firstName?: string | null
  surname?: string | null
  email?: string | null
  role?: unknown
  isSuperAdmin?: boolean | null
  permissions?: { operativeMode?: boolean | null; adminAccess?: boolean | null; manager?: boolean | null } | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
  ghost?: boolean | null
}

type TeamRowOperative = {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
}

const tradeOf = (row: { tradeTypePreset?: string | null; tradeTypeCustom?: string | null }) =>
  String(row.tradeTypeCustom ?? '').trim() || String(row.tradeTypePreset ?? '').trim() || 'General'

/**
 * A Team row's words (web's, moved here): the name, the line under it ("Operative · sam@example.com", "Operative · No
 * app login"), the trade and the names it is sorted by. `user` is their account; `operative` the `operatives` row on
 * its email, or the row itself for someone with no account. The trade is the row's, else "Management" for a person with
 * the manager flag, else the account's own.
 */
export function annualLeaveTeamPersonRow(input: { user?: TeamRowUser | null; operative?: TeamRowOperative | null }): AnnualLeaveTeamRow {
  const { user, operative } = input
  if (!user) {
    const row = operative ?? {}
    return {
      displayName: personSignatureName({ firstName: row.firstName ?? '', surname: row.lastName ?? '', email: row.email ?? '' }),
      subtitle: `Operative · ${row.email || 'No email'}`,
      tradeLabel: tradeOf(row),
      firstNameSort: row.firstName ?? '',
      surnameSort: row.lastName ?? '',
    }
  }
  const flags = user.permissions ?? {}
  const displayName = personSignatureName({ firstName: user.firstName ?? '', surname: user.surname ?? '', email: user.email ?? '' })
  const parts = displayName.split(/\s+/).filter(Boolean)
  const split = parts.length >= 2 ? [parts[0], parts[parts.length - 1]] : [displayName, displayName]
  const level =
    flags.operativeMode || user.role === 'operative'
      ? 'Operative'
      : flags.adminAccess || user.role === 'admin' || user.isSuperAdmin
        ? 'Admin'
        : flags.manager
          ? 'Manager'
          : 'Team member'
  return {
    displayName,
    subtitle: `${level} · ${user.email || ghostBadgeLabel(user)}`,
    tradeLabel: operative ? tradeOf(operative) : flags.manager ? 'Management' : tradeOf(user),
    firstNameSort: operative?.firstName ? operative.firstName : split[0],
    surnameSort: operative?.firstName ? (operative.lastName ?? '') : split[1],
  }
}
