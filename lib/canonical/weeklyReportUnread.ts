/**
 * Rulebook §7: the people the Weekly report could not read, by name. Everyone in a company's `members` and its creator
 * are on its roster (§1 "Anchored people"); one whose users document could not be read is missing from it, and with them
 * their timesheets and pay. When asking again can help (no connection, a timeout) the report stops and names them
 * (`weeklyReportUnreadNames`, `reportReadsCheck` `payFailedNames`). When the server refuses their document it never can,
 * so the report is made and says in one line what it does not have (`weeklyReportUnreadNotice`). Only somebody with a
 * booking, approved leave or a timesheet in the period counts: an old `members` entry with nothing in it leaves no figure
 * out.
 */
import { formerPersonForId, type FormerPersonInput } from './formerPeople'
import { memberNameFor, type MemberNames } from './memberNames'
import { documentDayKey } from './peopleDocuments'
import { UNKNOWN_BOOKING_PERSON_LABEL, bookingPersonIdHint } from './unresolvedBookingPeople'
import { bookingOccupiesDay } from './warningRows'
import { weeklyReportPersonName, type WeeklyReportOperative } from './weeklyReportPeople'
import type { WeeklyReportStoredSheet } from './weeklyReportTimesheets'

function idKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export type WeeklyReportUnreadPerson = {
  id: string
  /** The server refused their users document (`permission-denied`). Any other failure is not a refusal. */
  refused?: boolean | null
  /** Their stored timesheets; null = not read either. */
  timesheets?: ReadonlyArray<WeeklyReportStoredSheet> | null
  timesheetsRefused?: boolean | null
}

export type WeeklyReportUnreadInput = {
  /** `rosterMembersForOrganization` `unreadIds` whose read failed. */
  unread: ReadonlyArray<WeeklyReportUnreadPerson>
  /** The roster the report uses. An id one of them used before is that person, not somebody missing. */
  users: ReadonlyArray<{ id?: string | null; formerUserIds?: ReadonlyArray<string> | null }>
  operatives?: ReadonlyArray<{ id?: string | null; linkedUserId?: string | null; userId?: string | null; uid?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }> | null
  formerPeople?: ReadonlyArray<FormerPersonInput> | null
  memberNames?: MemberNames | null
  bookings: ReadonlyArray<{ operativeId?: string | null; date: unknown; status?: string | null }>
  managerSiteBookings: ReadonlyArray<{ userId?: string | null; date: unknown }>
  leave: ReadonlyArray<{ userId?: string | null; operativeId?: string | null; status?: string | null; startDayKey?: string | null; endDayKey?: string | null }>
  range: { startDayKey: string; endDayKey: string }
  timeZone: string
}

type UnreadPerson = { name: string; refused: boolean; hours: boolean; fromRow: boolean }

/** Who is missing, by the company's own name for them, else their `operatives` row, else their id; and what is theirs. */
function unreadPeople(input: WeeklyReportUnreadInput): UnreadPerson[] {
  const { startDayKey, endDayKey } = input.range
  const known = new Set(input.users.flatMap((user) => [user.id, ...(user.formerUserIds ?? [])]).map(idKey))
  const dayOf = (value: unknown) => documentDayKey(value, input.timeZone)
  const onADay = (value: unknown) => {
    const key = dayOf(value)
    return key != null && key >= startDayKey && key <= endDayKey
  }
  const overlaps = (start: string | null | undefined, end: string | null | undefined) =>
    Boolean(start && start <= endDayKey && (end || start) >= startDayKey)
  const booked = [
    ...input.bookings.flatMap((booking) => (bookingOccupiesDay(booking.status) && onADay(booking.date) ? [idKey(booking.operativeId)] : [])),
    ...input.managerSiteBookings.flatMap((booking) => (onADay(booking.date) ? [idKey(booking.userId)] : [])),
  ]
  const people: UnreadPerson[] = []
  for (const person of input.unread) {
    if (!idKey(person.id) || known.has(idKey(person.id)) || formerPersonForId(person.id, input.formerPeople)) continue
    const operatives = input.operatives ?? []
    const rows = operatives.filter((entry) => [entry.linkedUserId, entry.userId, entry.uid, entry.id].some((id) => idKey(id) === idKey(person.id)))
    const ids = new Set([person.id, ...rows.map((row) => row.id)].map(idKey).filter(Boolean))
    const hours = booked.some((id) => ids.has(id))
    const counts =
      person.timesheets == null ||
      person.timesheets.some((sheet) => sheet.id.startsWith('timesheet_') && overlaps(dayOf(sheet.data.weekStart), dayOf(sheet.data.weekEnd))) ||
      hours ||
      input.leave.some(
        (record) =>
          [record.userId, record.operativeId].some((id) => ids.has(idKey(id))) &&
          String(record.status ?? 'approved').toLowerCase() === 'approved' &&
          overlaps(record.startDayKey, record.endDayKey)
      )
    if (!counts) continue
    const rowName = (row: (typeof operatives)[number] | undefined, fallback: string) => weeklyReportPersonName(null, row as WeeklyReportOperative | undefined, fallback)
    const name = memberNameFor({ id: person.id }, input.memberNames)?.displayName || rowName(rows[0], `${UNKNOWN_BOOKING_PERSON_LABEL} · ${bookingPersonIdHint(person.id)}`)
    // The report prices a booking stored under an `operatives` row from that row. A row that only has the same name is
    // never taken for them; it only makes the line careful ("may be missing or wrong").
    const priced = new Set(operatives.filter((row) => rows.includes(row) || rowName(row, '') === name).map((row) => idKey(row.id)))
    people.push({
      name,
      refused: person.refused === true && (person.timesheets != null || person.timesheetsRefused === true),
      hours,
      fromRow: booked.some((id) => priced.has(id)),
    })
  }
  return people
}

/** Who stops the report: anybody the server did not refuse, because reading them again can help. */
export function weeklyReportUnreadNames(input: WeeklyReportUnreadInput): string[] {
  return unreadPeople(input).flatMap((person) => (person.refused ? [] : [person.name]))
}

/**
 * The line on the page and in every export (`weeklyReportFigures` `unreadNotice`) for the people the server refuses, or
 * null. The report has no pay for them and lists their hours as "Unknown"; a booking stored under the company's own
 * `operatives` row is priced from that row, without their timesheet and whatever else their own document says.
 */
export function weeklyReportUnreadNotice(input: WeeklyReportUnreadInput): string | null {
  const refused = unreadPeople(input).filter((person) => person.refused)
  const line = (people: UnreadPerson[], result: string) => {
    const names = [...new Set(people.map((person) => person.name))]
    if (names.length === 0) return []
    const whose = names.length === 1 ? `${names[0]}'s details` : `The details of ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    return [`${whose} could not be read, so ${result}`]
  }
  const without = refused.filter((person) => !person.fromRow)
  const lines = [
    ...line(without, `their pay is not in this report.${without.some((person) => person.hours) ? ' Their hours are listed as "Unknown".' : ''}`),
    ...line(refused.filter((person) => person.fromRow), 'their pay in this report may be missing or wrong.'),
  ]
  return lines.length > 0 ? lines.join(' ') : null
}
