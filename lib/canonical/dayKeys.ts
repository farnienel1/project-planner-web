/**
 * Day-key helpers shared by the canonical warning rules.
 * Plain date arithmetic in the organisation time zone. No business rules live here.
 */

import {
  LONDON_TIME_ZONE,
  addDaysInZone,
  dateFromDayKeyInZone,
  dayKeyInZone,
  isoWeekdayInZone,
} from '../orgTime/zoneTime'
import { englishDayKeyText } from './englishText'

export function zoneOrLondon(timeZone?: string | null): string {
  const value = String(timeZone || '').trim()
  return value || LONDON_TIME_ZONE
}

/** 1.200.0: how many days a pay report may span: ten years. A shorter limit left later days out of the total unsaid. */
export const PAY_REPORT_MAX_DAYS = 3660

/** Inclusive list of day keys, capped so a bad range cannot loop forever. */
export function eachDayKey(startKey: string, endKey: string, timeZone: string, cap = 400): string[] {
  if (!startKey || !endKey || startKey > endKey) return []
  const keys: string[] = []
  let cursor = dateFromDayKeyInZone(startKey, timeZone)
  while (dayKeyInZone(cursor, timeZone) <= endKey) {
    keys.push(dayKeyInZone(cursor, timeZone))
    cursor = addDaysInZone(cursor, 1, timeZone)
    if (keys.length > cap) break
  }
  return keys
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a day key. */
export function isoWeekdayOfDayKey(dayKey: string, timeZone: string): number {
  return isoWeekdayInZone(dateFromDayKeyInZone(dayKey, timeZone), timeZone)
}

/**
 * "Monday 12 October": the day key's own calendar day (rulebook 1.121.0 §1: fixed English words, not `Intl`; '' for a
 * key that is not "YYYY-MM-DD"). `timeZone` is kept for callers: a day key is already the organisation's day.
 */
export function formatLongDayKey(dayKey: string, _timeZone?: string): string {
  return englishDayKeyText(dayKey, 'weekdayDayMonth')
}

/**
 * Rulebook 1.35.0 §1, §12: the Monday–Sunday organisation week that contains `dayKey` (the week starts on Monday for
 * every organisation): its first and last day keys and its seven days, in the organisation zone.
 */
export function organizationWeekDayKeys(
  dayKey: string,
  timeZone?: string | null
): { startDayKey: string; endDayKey: string; dayKeys: string[] } {
  const zone = zoneOrLondon(timeZone)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey || '').trim())) return { startDayKey: '', endDayKey: '', dayKeys: [] }
  const day = dateFromDayKeyInZone(dayKey.trim(), zone)
  const iso = isoWeekdayInZone(day, zone)
  const startDayKey = dayKeyInZone(addDaysInZone(day, -(iso - 1), zone), zone)
  const endDayKey = dayKeyInZone(addDaysInZone(day, 7 - iso, zone), zone)
  return { startDayKey, endDayKey, dayKeys: eachDayKey(startDayKey, endDayKey, zone, 7) }
}

/** Whether `value` is a real calendar day written `YYYY-MM-DD` ("2026-02-30" is not). */
export function isPlainCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}
