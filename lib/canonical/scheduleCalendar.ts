/**
 * Rulebook §10 (Android P430): My Schedule's "Add this week to Calendar", as one rule. Before it the iPhone, web and
 * (soon) Android each built the events their own way: web had its own slot table and used the browser's zone, the
 * iPhone packed its Google / Outlook event in the phone's zone.
 *
 * Which hours a booking has is `slotInterval` under the working hours in effect on the booking's own day
 * (`bookingStandardDayOn`), never a table here. Every time is a wall-clock time in the organisation's zone
 * (`wallTimeInZone`), so it is right on the clock-change Sundays; a finish past midnight is on the next day. The words
 * are the iPhone's. A booking's notes never leave the app: no event carries them.
 */

import { dayKeyInZone, partsInZone, wallTimeInZone } from '../orgTime/zoneTime'
import { bookingDateMs } from './bookings'
import { organizationWeekDayKeys, zoneOrLondon } from './dayKeys'
import { formatClockMinutes, namedSlotKind, nextCalendarDayKey, parseClockMinutes, slotInterval, type StandardDayInput } from './engine'
import { ENGLISH_SHORT_MONTH_NAMES, calendarDayOfDayKey, englishDayKeyText } from './englishText'
import { bookingStandardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { idKey } from './personIds'
import { secondBookingPlaceLabel, secondBookingTimeLabel, type SecondBookingPlace } from './secondBooking'
import { bookingOccupiesDay } from './warningRows'

export type ScheduleCalendarCollection = 'bookings' | 'managerSiteBookings'

type ScheduleCalendarBookingRow = {
  id: string
  /** The organisation day `YYYY-MM-DD`; when missing it is worked out from `dateMs` (or an ISO `date`). */
  dayKey?: string | null
  dateMs?: number | null
  date?: string | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  /** Blank or missing counts, so every manager schedule booking does (they store none); a cancelled one never does. */
  status?: string | null
}

/** A labour booking as `parseBookingDocument` returns it. */
export type ScheduleCalendarLabourBooking = ScheduleCalendarBookingRow & { projectId?: string | null }

/** A manager schedule booking as `parseManagerSiteBookingDocument` returns it. */
export type ScheduleCalendarManagerBooking = ScheduleCalendarBookingRow & {
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
}

export type ScheduleCalendarEvent = {
  id: string
  collection: ScheduleCalendarCollection
  /** The booking's organisation day (an overnight booking's start day). */
  dayKey: string
  title: string
  startIso: string
  endIso: string
  /** Wall-clock times in `timeZone`, `YYYY-MM-DDTHH:mm`. */
  startLocal: string
  endLocal: string
  timeZone: string
}

export type ScheduleCalendarLeftOut = { id: string; collection: ScheduleCalendarCollection; dayKey: string; place: string }

export type ScheduleCalendarEvents = {
  events: ScheduleCalendarEvent[]
  /** Bookings whose day or times cannot be used, never given invented hours. `dayKey` is '' when the day is the problem. */
  leftOut: ScheduleCalendarLeftOut[]
  /** What to tell the person about them; '' when none were left out. */
  leftOutMessage: string
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MINUTES = 24 * 60

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function rowDayKey(row: ScheduleCalendarBookingRow, zone: string): string {
  const key = text(row.dayKey)
  // A day that does not exist (30 Feb) is not moved into the next month.
  if (key) return DAY_KEY.test(key) && calendarDayOfDayKey(key)?.d === Number(key.slice(8)) ? key : ''
  const ms = bookingDateMs(row.dateMs ?? row.date)
  const date = ms == null ? null : new Date(ms)
  return date && !Number.isNaN(date.getTime()) ? dayKeyInZone(date, zone) : ''
}

/** "C123 Station Rd"; a job this device has not loaded reads "Scheduled work", as its row does on My Schedule. */
function labourPlace(row: ScheduleCalendarLabourBooking, places: ReadonlyArray<SecondBookingPlace>): string {
  const key = idKey(row.projectId)
  const job = key ? places.find((place) => place && idKey(place.id) === key) : null
  return (job ? `${job.jobNumber ?? ''} ${job.siteName ?? ''}`.trim() : '') || 'Scheduled work'
}

/**
 * The iPhone's `scheduleLabel`. The clocks as stored, " · no break" when its break was removed; else the slot's name. A
 * labour AM or PM reads as its clock range that day (a manager's reads "AM" / "PM"), and labour alone has Evening and
 * Overtime.
 */
function timeWords(row: ScheduleCalendarBookingRow, labour: boolean, interval: { start: number; end: number } | null): string {
  const slot = labour ? namedSlotKind(row.timeSlot) : null
  if (interval && (slot === 'AM' || slot === 'PM')) {
    return `${formatClockMinutes(interval.start % DAY_MINUTES)}–${formatClockMinutes(interval.end % DAY_MINUTES)}`
  }
  if (!text(row.workStartTime) || !text(row.workEndTime)) {
    if (slot === 'EVENING') return 'Evening'
    if (slot === 'OVERTIME') return 'Overtime'
  }
  return secondBookingTimeLabel(row)
}

/**
 * `slotInterval`, but null when both clocks are stored and make no hours (08:00–08:00, or unreadable): it would answer
 * with the whole working day, which is not what was booked. A clock that is missing keeps its answer.
 */
function bookedInterval(row: ScheduleCalendarBookingRow, day: StandardDayInput | null): { start: number; end: number } | null {
  if (text(row.workStartTime) && text(row.workEndTime)) {
    const start = parseClockMinutes(row.workStartTime)
    const end = parseClockMinutes(row.workEndTime)
    if (start == null || end == null || start === end) return null
  }
  return slotInterval(row, day)
}

function instantOn(dayKey: string, minutes: number, zone: string): Date {
  let key = dayKey
  let left = minutes
  while (left >= DAY_MINUTES) {
    key = nextCalendarDayKey(key)
    left -= DAY_MINUTES
  }
  return wallTimeInZone(key, Math.floor(left / 60), left % 60, zone)
}

function localText(at: Date, zone: string): string {
  const parts = partsInZone(at, zone)
  return `${dayKeyInZone(at, zone)}T${formatClockMinutes(parts.h * 60 + parts.min)}`
}

/** "2 bookings were left out because their days or times cannot be used: Mon 21 Dec, Office; …"; '' for none. */
export function scheduleCalendarLeftOutMessage(leftOut: ReadonlyArray<{ dayKey?: string | null; place?: string | null }> | null | undefined): string {
  const rows = Array.isArray(leftOut) ? leftOut : []
  if (rows.length === 0) return ''
  const names = rows
    .map((row) => [englishDayKeyText(text(row?.dayKey), 'shortWeekdayDayShortMonth'), text(row?.place)].filter(Boolean).join(', '))
    .filter(Boolean)
  const lead =
    rows.length === 1
      ? '1 booking was left out because its day or times cannot be used'
      : `${rows.length} bookings were left out because their days or times cannot be used`
  return names.length > 0 ? `${lead}: ${names.join('; ')}.` : `${lead}.`
}

/**
 * The calendar events of the person's own bookings, earliest first. `labour` and `managerSchedule` are the reader rows
 * their My Schedule shows; `places` the jobs this device holds; `policyState` the working-hours state (or one policy, or
 * the standard day), read on each booking's own day; `timeZone` the organisation's. With `weekDayKey` (any day of the
 * week) only that Monday–Sunday organisation week's bookings are taken.
 *
 * A row whose `status` does not occupy the day (cancelled) is not an event. Only labour bookings store a status: a
 * manager schedule booking has none (`parseManagerSiteBookingDocument`), so every one is an event. A booking whose clocks
 * make no hours, that `slotInterval` gives none, or whose day cannot be read (whatever the week) is returned in `leftOut`
 * with the words to show.
 */
export function scheduleCalendarEvents(input: {
  labour?: ReadonlyArray<ScheduleCalendarLabourBooking> | null
  managerSchedule?: ReadonlyArray<ScheduleCalendarManagerBooking> | null
  places?: ReadonlyArray<SecondBookingPlace> | null
  policyState?: PayrollTimePolicyState | StandardDayInput | null
  timeZone?: string | null
  weekDayKey?: string | null
}): ScheduleCalendarEvents {
  const zone = zoneOrLondon(input?.timeZone)
  const places = Array.isArray(input?.places) ? input.places : []
  const week = text(input?.weekDayKey) ? organizationWeekDayKeys(text(input?.weekDayKey), zone).dayKeys : null
  const events: Array<ScheduleCalendarEvent & { startMs: number }> = []
  const leftOut: ScheduleCalendarLeftOut[] = []
  const seen = new Set<string>()

  const add = (row: ScheduleCalendarBookingRow, collection: ScheduleCalendarCollection, place: string) => {
    const id = text(row.id)
    const once = `${collection}|${idKey(id)}`
    if (!id || seen.has(once)) return
    if (text(row.status) && !bookingOccupiesDay(row.status)) return
    const dayKey = rowDayKey(row, zone)
    if (week && dayKey && !week.includes(dayKey)) return
    seen.add(once)
    const interval = dayKey ? bookedInterval(row, bookingStandardDayOn(input?.policyState, dayKey)) : null
    if (!interval || interval.end <= interval.start) {
      leftOut.push({ id, collection, dayKey, place })
      return
    }
    const start = instantOn(dayKey, interval.start, zone)
    let end = instantOn(dayKey, interval.end, zone)
    // A time inside the hour the clocks skip does not exist: `wallTimeInZone` puts it an hour later in London, an hour
    // earlier in New York. If that leaves the finish at or before the start, the booking keeps its booked length.
    if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + (interval.end - interval.start) * 60_000)
    events.push({
      id,
      collection,
      dayKey,
      title: `${place} – ${timeWords(row, collection === 'bookings', interval)}`,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startLocal: localText(start, zone),
      endLocal: localText(end, zone),
      timeZone: zone,
      startMs: start.getTime(),
    })
  }

  for (const row of Array.isArray(input?.labour) ? input.labour : []) {
    if (row) add(row, 'bookings', labourPlace(row, places))
  }
  for (const row of Array.isArray(input?.managerSchedule) ? input.managerSchedule : []) {
    if (row) add(row, 'managerSiteBookings', secondBookingPlaceLabel(row, places).trim() || 'Site')
  }

  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  events.sort((a, b) => a.startMs - b.startMs || order(a.endIso, b.endIso) || order(a.id, b.id))
  leftOut.sort((a, b) => order(a.dayKey, b.dayKey) || order(a.id, b.id))
  return {
    events: events.map(({ startMs: _startMs, ...event }) => event),
    leftOut,
    leftOutMessage: scheduleCalendarLeftOutMessage(leftOut),
  }
}

// MARK: - The .ics file

/** RFC 5545 TEXT: backslash, semicolon, comma and line breaks escaped; other control characters dropped. */
function icsText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

/** Lines of at most 75 octets (UTF-8), continuation lines starting with a space; a character is never split. */
function foldIcsLine(line: string): string {
  let out = ''
  let octets = 0
  for (const raw of Array.from(line)) {
    const point = raw.codePointAt(0) ?? 0
    // Half an emoji on its own cannot be written as UTF-8.
    const char = point >= 0xd800 && point <= 0xdfff ? '\uFFFD' : raw
    const size = point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
    if (octets + size > 75) {
      out += '\r\n '
      octets = 1
    }
    out += char
    octets += size
  }
  return out
}

/** `20261221T073000Z`, or '' for an instant that cannot be read. */
function icsUtc(iso: unknown): string {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN
  return Number.isNaN(ms) ? '' : `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
}

/**
 * The `.ics` text of `scheduleCalendarEvents(...).events`: one VEVENT per booking, CRLF lines folded at 75 octets.
 *
 * Times are UTC, not `TZID` + `VTIMEZONE`: Google, Apple and Outlook all read a `Z` time as the exact instant, while
 * they disagree about a file's own time-zone block (Google ignores it and looks the name up, Outlook wants Windows zone
 * names). These are single events, so there is no repeat for a zone to govern. `UID` is `pp-booking-<id>@projectplanner`
 * with the id as stored (`pp-booking-<id>-manager@projectplanner` for a manager schedule booking, whose id may be a labour
 * booking's too), so adding the week again updates the events where the calendar app matches them.
 *
 * `stampIso` (DTSTAMP) is when the file is made, passed in by the app: the rule never reads a clock. Always pass it.
 * Without one each event is stamped with its own start, which keeps the file valid, but a calendar app that compares
 * stamps may then not see a later file as newer.
 *
 * '' when there is nothing to export (a calendar with no events is not a valid file): show
 * `SCHEDULE_CALENDAR_COPY.noBookings` and make no file.
 */
export function scheduleCalendarIcs(input: {
  events?: ReadonlyArray<Pick<ScheduleCalendarEvent, 'id' | 'title' | 'startIso' | 'endIso'> & { collection?: ScheduleCalendarCollection | null }> | null
  calendarName?: string | null
  stampIso?: string | null
}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Project Planner//My Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(text(input?.calendarName) || scheduleCalendarName(null))}`,
  ]
  const head = lines.length
  const stamp = icsUtc(input?.stampIso)
  for (const event of Array.isArray(input?.events) ? input.events : []) {
    const start = icsUtc(event?.startIso)
    const end = icsUtc(event?.endIso)
    if (!start || !end) continue
    const suffix = event.collection === 'managerSiteBookings' ? '-manager' : ''
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsText(`pp-booking-${event.id}${suffix}@projectplanner`)}`,
      `DTSTAMP:${stamp || start}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${icsText(event.title)}`,
      'END:VEVENT'
    )
  }
  if (lines.length === head) return ''
  lines.push('END:VCALENDAR')
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`
}

/** "Acme Ltd – My Schedule", or "My Schedule" with no company name. */
export function scheduleCalendarName(organizationName?: string | null): string {
  const name = text(organizationName)
  return name ? `${name} – My Schedule` : 'My Schedule'
}

/** "my-schedule-2026-12-21.ics": the Monday of the week holding `weekDayKey`. */
export function scheduleCalendarFileName(weekDayKey?: string | null): string {
  const monday = organizationWeekDayKeys(text(weekDayKey)).startDayKey
  return monday ? `my-schedule-${monday}.ics` : 'my-schedule.ics'
}

// MARK: - One event for a compose link

export type ScheduleCalendarPackedEvent = {
  title: string
  /** The week's bookings, one per line; '' for a single booking. */
  details: string
  startIso: string
  endIso: string
  startLocal: string
  endLocal: string
  timeZone: string
}

function shortDay(dayKey: string): string {
  const day = calendarDayOfDayKey(dayKey)
  return day ? `${day.d} ${ENGLISH_SHORT_MONTH_NAMES[day.m - 1]}` : ''
}

/**
 * The iPhone's one event for a Google or Outlook compose screen, which takes only one: a single booking as it is, or
 * the first booking's time with "Project Planner — 21 Dec–24 Dec" as title and every booking listed in the details. All
 * days and times are the organisation's. Null with no events (show `SCHEDULE_CALENDAR_COPY.noBookings`).
 */
export function scheduleCalendarPackedEvent(input: {
  events?: ReadonlyArray<ScheduleCalendarEvent> | null
}): ScheduleCalendarPackedEvent | null {
  const events = (Array.isArray(input?.events) ? input.events : [])
    .filter((event) => event && icsUtc(event.startIso) && icsUtc(event.endIso))
    .sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso))
  const first = events[0]
  if (!first) return null
  const { startIso, endIso, startLocal, endLocal, timeZone } = first
  const times = { startIso, endIso, startLocal, endLocal, timeZone }
  if (events.length === 1) return { title: first.title, details: '', ...times }
  const last = events[events.length - 1]
  return {
    title: `Project Planner — ${shortDay(first.startLocal.slice(0, 10))}–${shortDay(last.startLocal.slice(0, 10))}`,
    details: [
      'This week’s Project Planner bookings:',
      '',
      ...events.map(
        (event) =>
          `${englishDayKeyText(event.startLocal.slice(0, 10), 'shortWeekdayDayShortMonth')}  ${event.startLocal.slice(11)}–${event.endLocal.slice(11)}  ${event.title}`
      ),
    ].join('\n'),
    ...times,
  }
}

// MARK: - Words (the iPhone's)

export type ScheduleCalendarDestination = 'apple' | 'google' | 'outlook'

export const SCHEDULE_CALENDAR_COPY = {
  button: 'Add this week to Calendar',
  noBookings: 'No bookings this week to add.',
  pickerTitle: 'Add this week',
  pickerSubtitle: 'Choose which calendar to add this week’s bookings to.',
  cancel: 'Cancel',
  destinations: {
    apple: { title: 'Apple Calendar', subtitle: 'Adds this week’s bookings to the Calendar app on this iPhone.' },
    google: { title: 'Google Calendar', subtitle: 'Opens Google Calendar, or Gmail if that’s what you use.' },
    outlook: { title: 'Outlook', subtitle: 'Opens Outlook to add this week’s bookings.' },
  },
  /** Where the app hands over the `.ics` file (web; Android shares it), so the iPhone has no words for it. */
  file: { title: 'Apple Calendar / default app', subtitle: 'Download .ics — opens on Mac, iPhone, or Windows' },
  /** Web only: it opens the calendar's website for one booking, and downloads the file for several. */
  web: {
    googleOne: 'Add event in browser',
    googleWeek: 'Download .ics to import (full week)',
    outlookOne: 'Add event on outlook.com',
    outlookWeek: 'Download .ics for Outlook desktop or web',
  },
  /** iPhone only: it writes to the phone's calendar and so needs permission. */
  accessDenied:
    'Calendar access is off for Project Planner on this iPhone. Turn it on in iOS Settings > Privacy & Security > Calendars.',
} as const

/**
 * What to say after an app was opened or events were written to the phone's own calendar: `savedCount` events written,
 * `opened` whether the calendar app or site opened.
 */
export function scheduleCalendarResultMessage(input: {
  destination: ScheduleCalendarDestination
  savedCount?: number | null
  opened?: boolean | null
}): string {
  const app = SCHEDULE_CALENDAR_COPY.destinations[input?.destination] ?? SCHEDULE_CALENDAR_COPY.destinations.apple
  const saved = Number.isFinite(Number(input?.savedCount)) ? Math.max(0, Math.floor(Number(input?.savedCount))) : 0
  if (app === SCHEDULE_CALENDAR_COPY.destinations.apple) {
    return saved > 0 ? `Added ${saved} event(s) to Apple Calendar.` : 'Could not add events to Apple Calendar.'
  }
  if (saved > 0) {
    return input?.opened === true
      ? `Added ${saved} event(s) and opened ${app.title}.`
      : `Added ${saved} event(s) to ${app.title}. Open ${app.title} to see them.`
  }
  return input?.opened === true
    ? `Opened ${app.title} with this week’s bookings. Save the event to add it.`
    : `Could not open ${app.title}. Install the app, or add the account in iOS Settings > Calendar.`
}

/**
 * What to say after the `.ics` file was downloaded, by the row that was chosen (`apple` is the plain download). The
 * iPhone writes to the phone's calendar instead of making a file, so these words are web's.
 */
export function scheduleCalendarFileMessage(input: { destination?: ScheduleCalendarDestination | null; count?: number | null }): string {
  const count = Number.isFinite(Number(input?.count)) ? Math.max(0, Math.floor(Number(input?.count))) : 0
  if (count === 0) return SCHEDULE_CALENDAR_COPY.noBookings
  if (input?.destination === 'google' && count > 1) {
    return `Downloaded ${count} bookings as a calendar file. In Google Calendar, go to Settings → Import & export → Import and select the file.`
  }
  if (input?.destination === 'outlook' && count > 1) {
    return `Downloaded ${count} bookings as a calendar file. Open it in Outlook desktop, or import via Outlook on the web.`
  }
  return count === 1
    ? 'Calendar file downloaded — open it to add the event to your calendar app.'
    : `Calendar file downloaded with ${count} events — open it in Apple Calendar, Outlook, or import into Google Calendar.`
}
