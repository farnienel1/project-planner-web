/**
 * Rulebook 1.121.0 §1: date words that read the same on every engine.
 *
 * Text the rulebook returns for a screen, PDF, email or message is built here from fixed English names, never from
 * `Intl.DateTimeFormat` / `toLocale*` text: the iPhone runs the packed script in JavaScriptCore, whose ICU (and so its
 * words, commas and short month names) differs from Node's and changes with each iOS release. Each style reproduces
 * the `en-GB` text Node 20 (ICU 78) printed before 1.121.0, so no web text changed:
 *
 * - `weekdayDayMonthYear` "Tuesday, 17 November 2026"
 * - `weekdayDayMonth` "Tuesday 17 November" (ICU prints no comma without the year)
 * - `dayMonthYear` "17 November 2026"
 * - `dayShortMonthYear` "17 Nov 2026" (September is "Sept", as `en-GB` prints it)
 * - `weekdayDayShortMonth` "Tuesday 17 Nov" (1.121.3, Home's header; no comma without the year, "Sept")
 *
 * Time-zone arithmetic (which calendar day and clock an instant falls on) still uses `partsInZone`; only numbers come
 * out of it, never words. A day key must be "YYYY-MM-DD" with leading zeros: anything else ("2026-1-5", junk) gives ''
 * where the `Intl` text used to print the day or throw.
 */

import { partsInZone } from '../orgTime/zoneTime'

/** Monday first (ISO weekday 1 … 7 → index 0 … 6). */
export const ENGLISH_WEEKDAY_NAMES: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const ENGLISH_MONTH_NAMES: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
/** `en-GB` short months, as Node printed them before 1.121.0 ("Sept", not "Sep"). */
export const ENGLISH_SHORT_MONTH_NAMES: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

export type EnglishDayTextStyle =
  | 'weekdayDayMonthYear'
  | 'weekdayDayMonth'
  | 'dayMonthYear'
  | 'dayShortMonthYear'
  | 'weekdayDayShortMonth'
  | 'shortWeekdayDayShortMonth'

export type CalendarDay = { y: number; m: number; d: number }

/**
 * The calendar day of a "YYYY-MM-DD" key, an out-of-range day rolled over as `Date.UTC` does (2026-02-31 → 3 March),
 * as `dateFromDayKeyInZone` reads it. Null for anything else.
 */
export function calendarDayOfDayKey(dayKey: string): CalendarDay | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey ?? '').trim())
  if (!match) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(date.getTime())) return null
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }
}

function isoWeekdayIndex(day: CalendarDay): number {
  const js = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()
  return js === 0 ? 6 : js - 1
}

/** One calendar day as English text in `style` (see the file comment). */
export function englishDayText(day: CalendarDay, style: EnglishDayTextStyle): string {
  const weekday = ENGLISH_WEEKDAY_NAMES[isoWeekdayIndex(day)]
  const month = ENGLISH_MONTH_NAMES[day.m - 1]
  switch (style) {
    case 'weekdayDayMonthYear':
      return `${weekday}, ${day.d} ${month} ${day.y}`
    case 'weekdayDayMonth':
      return `${weekday} ${day.d} ${month}`
    case 'dayMonthYear':
      return `${day.d} ${month} ${day.y}`
    case 'dayShortMonthYear':
      return `${day.d} ${ENGLISH_SHORT_MONTH_NAMES[day.m - 1]} ${day.y}`
    case 'weekdayDayShortMonth':
      return `${weekday} ${day.d} ${ENGLISH_SHORT_MONTH_NAMES[day.m - 1]}`
    case 'shortWeekdayDayShortMonth':
      return `${weekday.slice(0, 3)} ${day.d} ${ENGLISH_SHORT_MONTH_NAMES[day.m - 1]}`
  }
}

/** A day key as English text; '' for a key that is not "YYYY-MM-DD". No zone: a day key is already the organisation's day. */
export function englishDayKeyText(dayKey: string, style: EnglishDayTextStyle): string {
  const day = calendarDayOfDayKey(dayKey)
  return day ? englishDayText(day, style) : ''
}

/**
 * An instant's calendar day in `timeZone` as English text. Throws `RangeError` for an unknown zone or an invalid
 * date, as `Intl.DateTimeFormat` did, so callers keep their London fallback.
 */
export function englishInstantDayText(at: Date, timeZone: string, style: EnglishDayTextStyle): string {
  const parts = partsInZone(at, timeZone)
  return englishDayText({ y: parts.y, m: parts.m, d: parts.d }, style)
}

/**
 * Rulebook 1.121.3 §6: Home's header date, "Tuesday 8 Dec": the calendar day of `at` (a Date or epoch milliseconds) in
 * the organisation's zone, `weekdayDayShortMonth`. The text web Home printed with `Intl` (`en-GB`, weekday long, day
 * numeric, month short) before 1.121.3. Throws `RangeError` for an unknown zone or an invalid instant, as `Intl` did.
 */
export function homeHeaderDayLabel(at: Date | number, timeZone: string): string {
  return englishInstantDayText(at instanceof Date ? at : new Date(Number(at)), timeZone, 'weekdayDayShortMonth')
}

/** "6 Nov 2026, 14:05": an instant's day and 24-hour clock in `timeZone` (the `en-GB` stamp before 1.121.0). */
export function englishInstantStampText(at: Date, timeZone: string): string {
  const parts = partsInZone(at, timeZone)
  const clock = `${String(parts.h).padStart(2, '0')}:${String(parts.min).padStart(2, '0')}`
  return `${englishDayText({ y: parts.y, m: parts.m, d: parts.d }, 'dayShortMonthYear')}, ${clock}`
}

/** "10,000": a whole number with a comma every three digits (the `en-GB` grouping before 1.121.0). */
export function englishGroupedNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const negative = value < 0
  const [whole, fraction] = String(Math.abs(value)).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`
}
