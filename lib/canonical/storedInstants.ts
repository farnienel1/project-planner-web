/** How an instant looks inside a stored document, as an SDK gives it or once it is JSON (1.139.0). No SDK import. */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** The first and last instant of the years a day can be written with, 0000 to 9999, UTC (a Firestore time holds 0001 to 9999). */
const FIRST_CALENDAR_MS = -62_167_219_200_000
const LAST_CALENDAR_MS = 253_402_300_799_999

/**
 * An instant (epoch ms) when a calendar has it, else null. A stored number out of range (a time in nanoseconds) has no
 * day and made the reader of a whole list throw; every reader treats it as "no date", so the list is read. What is worked
 * out from the list asks `recordDatesOffCalendar` first, and a signature or a decision is read with `doneInstantMs`.
 */
export function calendarInstantMs(ms: number | null | undefined): number | null {
  return typeof ms === 'number' && ms >= FIRST_CALENDAR_MS && ms <= LAST_CALENDAR_MS ? ms : null
}

/**
 * The time something was done (signed, exported, decided, sent). One past the calendar still says that it was done, so it
 * reads as the calendar's last instant, never as "not done".
 */
export function doneInstantMs(ms: number | null | undefined): number | null {
  return typeof ms === 'number' && ms > LAST_CALENDAR_MS ? LAST_CALENDAR_MS : calendarInstantMs(ms)
}

/** A date is stored here, and it is on no calendar. False for no date, and for words that are not a date. */
export function dateOffCalendar(value: unknown): boolean {
  const ms = storedMs(value)
  return ms != null && !Number.isNaN(ms) && calendarInstantMs(ms) == null
}

function storedMs(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string') return Date.parse(value.trim())
  if (!isRecord(value)) return null
  const seconds = value.seconds ?? value._seconds
  if (typeof seconds === 'number') return Number.isFinite(seconds) ? seconds * 1000 : null
  try {
    if (typeof value.toMillis === 'function') return Number(value.toMillis())
    if (typeof value.toDate === 'function') return Number(value.toDate())
  } catch {
    // Unreadable: no date.
  }
  return null
}

/** A Date, or an SDK Timestamp (anything with `toMillis`). */
export function isSdkInstant(value: unknown): boolean {
  return value instanceof Date || (isRecord(value) && typeof value.toMillis === 'function')
}

/** `{ seconds, nanoseconds }` and nothing else: how an SDK Timestamp reads once it is JSON. */
export function isJsonTimestamp(value: unknown): boolean {
  if (!isRecord(value)) return false
  const keys = Object.keys(value).sort().join(',')
  return (keys === 'nanoseconds,seconds' || keys === '_nanoseconds,_seconds') && Object.values(value).every((part) => typeof part === 'number')
}

/** The path of every instant in a value copied from a stored document (`weekStart`, `expenseEntries.0.date`). */
export function storedInstantPaths(value: unknown, path = ''): string[] {
  if (isSdkInstant(value) || isJsonTimestamp(value)) return [path]
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, entry]) => storedInstantPaths(entry, path ? `${path}.${key}` : key))
}
