/**
 * Default required-delivery instant for a material order, and whether a send
 * includes that instant. Quotes never include a day or time — the template
 * asks the wholesaler to confirm availability and time.
 *
 * The default is tomorrow 08:00 in the organisation zone. If the user opens
 * Send on Saturday or Sunday, it is the next Monday 08:00. The materials-list
 * day is not the delivery day.
 */

import {
  addDaysInZone,
  dayKeyInZone,
  isoWeekdayInZone,
  partsInZone,
  wallTimeInZone,
} from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { englishInstantDayText } from './englishText'
import { formatClockMinutes } from './engine'

export const DEFAULT_MATERIAL_DELIVERY_HOUR = 8
export const DEFAULT_MATERIAL_DELIVERY_MINUTE = 0
export const DEFAULT_MATERIAL_DELIVERY_CLOCK = '08:00'
export const DEFAULT_MATERIAL_DELIVERY_MINUTES =
  DEFAULT_MATERIAL_DELIVERY_HOUR * 60 + DEFAULT_MATERIAL_DELIVERY_MINUTE

export type MaterialSendKind = 'quote' | 'order'

/** Orders carry a required day and time. Quotes never do. */
export function materialOrderIncludesDeliveryRequired(requestType: string | null | undefined): boolean {
  return String(requestType || '').trim().toLowerCase() === 'order'
}

/**
 * Coverage day for the default required delivery.
 * Saturday → Monday. Sunday → Monday. Any other day → tomorrow.
 */
export function defaultMaterialDeliveryDayKey(referenceIso: string, timeZone?: string | null): string {
  const zone = zoneOrLondon(timeZone)
  const now = new Date(referenceIso)
  if (Number.isNaN(now.getTime())) {
    return dayKeyInZone(new Date(), zone)
  }
  const weekday = isoWeekdayInZone(now, zone)
  const daysAhead = weekday === 6 ? 2 : 1
  return dayKeyInZone(addDaysInZone(now, daysAhead, zone), zone)
}

/**
 * The instant the wall clock in the organisation zone reads `clockMinutes` (minutes after midnight, 0–1440) on `dayKey`.
 * Rulebook 1.135.0 (P440): built from the wall-clock time with `wallTimeInZone`, as the booking clock rules are, never
 * "midnight + N minutes", so on a clock-change day 09:00 is still 09:00 local (before 1.135.0, 29 Mar 2026 09:00 in
 * Europe/London came out as 10:00 BST and 25 Oct 2026 09:00 as 08:00 GMT). 1440 is midnight at the end of the day.
 */
export function materialDeliveryInstant(
  dayKey: string,
  clockMinutes: number,
  timeZone?: string | null
): Date {
  const zone = zoneOrLondon(timeZone)
  const clamped = Math.max(0, Math.min(Math.round(clockMinutes), 24 * 60))
  return wallTimeInZone(dayKey, Math.floor(clamped / 60), clamped % 60, zone)
}

export function defaultMaterialDeliveryRequiredAt(referenceIso: string, timeZone?: string | null): Date {
  return materialDeliveryInstant(
    defaultMaterialDeliveryDayKey(referenceIso, timeZone),
    DEFAULT_MATERIAL_DELIVERY_MINUTES,
    timeZone
  )
}

export function clockMinutesFromDeliveryInstant(at: Date, timeZone?: string | null): number {
  const zone = zoneOrLondon(timeZone)
  const parts = partsInZone(at, zone)
  return parts.h * 60 + parts.min
}

/**
 * "Monday 12 October at 08:00" in the organisation zone. Rulebook 1.156.0 §28 (P27 item 39): `at` may also be epoch
 * milliseconds or an ISO instant with its zone, as the phones hold it. Anything else that is no instant, null included,
 * gives ''.
 */
export function formatMaterialDeliveryRequired(at: Date | number | string | null | undefined, timeZone?: string | null): string {
  // Not `instanceof Date`: the email server runs the packed script in its own context, where its Dates are another class.
  const isDate = typeof (at as Date | null | undefined)?.getTime === 'function'
  if (!isDate && typeof at !== 'number' && typeof at !== 'string') return ''
  const zone = zoneOrLondon(timeZone)
  const instant = isDate ? (at as Date) : new Date(at as number | string)
  if (!isDate && Number.isNaN(instant.getTime())) return ''
  // Rulebook 1.121.0 §1: fixed English words, not `Intl`.
  const day = englishInstantDayText(instant, zone, 'weekdayDayMonth')
  return `${day} at ${formatClockMinutes(clockMinutesFromDeliveryInstant(instant, zone))}`
}
