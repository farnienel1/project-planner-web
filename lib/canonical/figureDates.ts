/**
 * A stored date no calendar has never costs the list it stands in (`calendarInstantMs`), and never gives a figure either
 * (§7, §8): a rate change, leave, a booking, a claim or a change of employment type whose day is not known could be in the
 * period or not. Whoever works out pay asks here first, and says what could not be read (`reportReadsCheck`,
 * `timesheetSnapshotReady`).
 */
import { HOLIDAY_DOCUMENT_KEYS } from './holidayDocument'
import { EXPENSE_ITEMS_COLLECTION, PRICE_WORK_ITEMS_COLLECTION } from './payeClaims'
import { PAY_RATE_HISTORY_COLLECTION } from './payRate'
import { dateOffCalendar } from './storedInstants'

type Row = Record<string, unknown>

/** What a screen says when a figure is not worked out for this reason and no longer text names the records. */
export const STORED_DATE_UNREAD_MESSAGE = 'A stored date could not be read.'

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])
const anyOf = (row: Row, keys: ReadonlyArray<string>) => keys.some((key) => dateOffCalendar(row[key]))
/** Readers take the first of these keys that is stored. */
const firstOf = (row: Row, keys: ReadonlyArray<string>) => dateOffCalendar(row[keys.find((key) => row[key] != null && row[key] !== '') ?? ''])

const CHECKS: Record<string, (row: Row) => boolean> = {
  bookings: (row) => dateOffCalendar(row.date),
  managerSiteBookings: (row) => dateOffCalendar(row.date),
  subcontractorBookings: (row) => dateOffCalendar(row.date),
  holidayBookings: (row) => firstOf(row, HOLIDAY_DOCUMENT_KEYS.start) || firstOf(row, HOLIDAY_DOCUMENT_KEYS.end),
  [PAY_RATE_HISTORY_COLLECTION]: (row) => dateOffCalendar(row.effectiveAt),
  [PRICE_WORK_ITEMS_COLLECTION]: (row) => anyOf(row, ['startDate', 'endDate']),
  [EXPENSE_ITEMS_COLLECTION]: (row) => dateOffCalendar(row.date),
  // A timesheet: its days and those of what it claims. Its signatures and export are read with `doneInstantMs`.
  settings: (row) =>
    anyOf(row, ['weekStart', 'weekEnd']) ||
    [...rows(row.expenseEntries), ...rows(row.priceWorkEntries), ...rows(row.lateExtras)].some((entry) => anyOf(entry, ['date', 'startDate', 'endDate'])),
}

/** Whether a stored document of this collection (a timesheet is in `settings`) has a day its figures need, on no calendar. */
export function recordDatesOffCalendar(collection: string, data: Row | null | undefined): boolean {
  return Boolean(data) && (CHECKS[collection]?.(data as Row) ?? false)
}

/**
 * A person as `parseUserDocument` gives them: a change of employment type is stored, and its day is on no calendar. Which
 * type a day had is not known, so nobody works out their pay.
 */
export function employmentTypeChangeUnread(
  person: { employmentTypeTransitionFrom?: string | null; employmentTypeEffectiveAt?: unknown; employmentTypeEffectiveAtMs?: unknown } | null | undefined
): boolean {
  if (!person?.employmentTypeTransitionFrom) return false
  const at = person.employmentTypeEffectiveAt ?? person.employmentTypeEffectiveAtMs
  return at == null || at === '' || dateOffCalendar(at)
}
