/**
 * Rulebook 1.124.0 §4.3 (Android P54): the booking date chips ("Today", "Next 3 working days", "Next 5 working days")
 * Before 1.124.0 they lived in iOS Swift (`ScheduleDateSelectionPolicy.quickSelect`) and web `setQuickSelectWeekdays`.
 * Saturday and Sunday stay bookable together whatever their rules (§4.3, 1.18.0): the iPhone's refusal when their
 * rules differ (`saturdaySundaySelectionAllowed`) breaks that rule and is not carried into the rulebook.
 */
import { calendarDayOfDayKey } from './englishText'
import { nextCalendarDayKey } from './engine'

/** The date chips: `days` working days from today. */
export const SCHEDULE_QUICK_SELECT_OPTIONS = [
  { id: 'today', days: 1, label: 'Today' },
  { id: 'next3', days: 3, label: 'Next 3 working days' },
  { id: 'next5', days: 5, label: 'Next 5 working days' },
] as const


function isWeekendKey(dayKey: string): boolean {
  const day = calendarDayOfDayKey(dayKey)
  if (!day) return false
  const js = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()
  return js === 0 || js === 6
}

/**
 * The days a chip selects: `count` working days (Monday–Friday) from `todayDayKey` (the organisation's today,
 * included when it is a working day), in order. Owner decision 14 Dec (P54): a bank holiday (`bankHolidayDayKeys`, the
 * region's) is skipped like a weekend day. Example: "Today" on a Saturday selects Monday. Empty for a bad day key or a
 * count below 1. Looks at most 60 days ahead.
 */
export function scheduleQuickSelectDays(input: {
  todayDayKey: string
  count: number
  bankHolidayDayKeys?: ReadonlyArray<string> | null
}): string[] {
  const count = Math.floor(Number(input?.count))
  let cursor = String(input?.todayDayKey ?? '').trim()
  if (!calendarDayOfDayKey(cursor) || !(count >= 1)) return []
  const holidays = new Set((input.bankHolidayDayKeys || []).map((key) => String(key).trim()))
  const out: string[] = []
  for (let guard = 0; guard < 60 && out.length < count; guard += 1) {
    if (!isWeekendKey(cursor) && !holidays.has(cursor)) out.push(cursor)
    cursor = nextCalendarDayKey(cursor)
  }
  return out
}
