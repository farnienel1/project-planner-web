/**
 * Rulebook 1.144.0 §4.3 (P74): the slot choice on an Edit booking screen, and what a save writes for it.
 *
 * Moved from web's Daily Overview booking sheet (`lib/daily-overview/bookingSheetSlot.ts`, owner bug 23 Nov) unchanged.
 * The chips are the day's own (`allowedTimeSlotsOnDay`: Full day and Custom Monday–Friday, Custom on Saturday and
 * Sunday) plus the slot the booking already stores, which is never rewritten by opening the screen.
 */
import { allowedTimeSlotsOnDay, customHoursPrefillForDays, type BookingSlotChoice } from './bookingSlots'
import { formatClockMinutes, slotInterval } from './engine'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { bookingStandardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'

export type EditSlotChoice = BookingSlotChoice

/** The chips' words, in the order every screen shows them. */
export const EDIT_BOOKING_SLOT_LABELS: ReadonlyArray<{ value: EditSlotChoice; label: string }> = [
  { value: 'AM', label: 'Morning (AM)' },
  { value: 'PM', label: 'Afternoon (PM)' },
  { value: 'FULL DAY', label: 'Full day' },
  { value: 'CUSTOM', label: 'Custom hours' },
]

function compactSlotWord(raw: string | null | undefined): string {
  return String(raw ?? '').toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Whether a stored slot word is one of the four chips (Evening, Overtime, a blank or an unknown word are not). */
export function editSlotWordKnown(raw: string | null | undefined): boolean {
  const compact = compactSlotWord(raw)
  return (
    compact === 'AM' ||
    compact === 'PM' ||
    compact.includes('MORNING') ||
    compact.includes('AFTERNOON') ||
    compact.includes('FULL') ||
    compact.includes('CUSTOM')
  )
}

/**
 * The stored slot as a chip. A word that is none of the chips reads as Custom when the booking has both clock times,
 * else Full day — never Full day over stored times, which would change the pay.
 */
export function editSlotSelected(
  raw: string | null | undefined,
  times?: { workStartTime?: string | null; workEndTime?: string | null } | null
): EditSlotChoice {
  const compact = compactSlotWord(raw)
  if (!editSlotWordKnown(raw)) return times?.workStartTime && times?.workEndTime ? 'CUSTOM' : 'FULL DAY'
  if (compact === 'AM' || compact.includes('MORNING')) return 'AM'
  if (compact === 'PM' || compact.includes('AFTERNOON')) return 'PM'
  if (compact.includes('CUSTOM')) return 'CUSTOM'
  return 'FULL DAY'
}

/** The chips for a booking on that day: the day's own slots plus the slot the booking already stores. */
export function editSlotChips(
  dayKey: string,
  selected: EditSlotChoice,
  timeZone?: string | null
): Array<{ value: EditSlotChoice; label: string }> {
  const offered = allowedTimeSlotsOnDay(dayKey, null, timeZone)
  return EDIT_BOOKING_SLOT_LABELS.filter((chip) => chip.value === selected || offered.includes(chip.value)).map((chip) => ({ ...chip }))
}

/**
 * What an Edit booking screen opens with: the chips to offer, the one selected, whether the stored word is itself a
 * chip (`storedSlotKnown` false for Evening, Overtime, unknown), and the times to show — the booking's own clock
 * times; else a named slot's clock range that day; else the day's custom-hours prefill. `policyState` is one policy or
 * the organisation's working-hours state, read on the booking's day.
 */
export function editSlotChoices(input: {
  storedTimeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  dayKey: string
  timeZone?: string | null
  policyState?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
}): {
  chips: Array<{ value: EditSlotChoice; label: string }>
  selected: EditSlotChoice
  storedSlotKnown: boolean
  openedTimes: { start: string; end: string } | null
} {
  const selected = editSlotSelected(input.storedTimeSlot, input)
  const storedSlotKnown = editSlotWordKnown(input.storedTimeSlot)
  const chips = editSlotChips(input.dayKey, selected, input.timeZone)
  const prefill = customHoursPrefillForDays(input.policyState ?? null, [input.dayKey], input.timeZone)
  let openedTimes = prefill ? { start: prefill.start, end: prefill.end } : null
  if (input.workStartTime && input.workEndTime) openedTimes = { start: input.workStartTime, end: input.workEndTime }
  else if (storedSlotKnown && selected !== 'CUSTOM') {
    const interval = slotInterval({ timeSlot: selected }, bookingStandardDayOn(input.policyState ?? null, input.dayKey))
    if (interval) openedTimes = { start: formatClockMinutes(interval.start), end: formatClockMinutes(interval.end) }
  }
  return { chips, selected, storedSlotKnown, openedTimes }
}

export type EditSlotCollection = 'bookings' | 'managerSiteBookings'

/** The stored word for a chip (labour `FULL DAY`, manager schedule `FULL_DAY`; Custom is `CUSTOM_HOURS` in both). */
export function editSlotWord(chip: EditSlotChoice, collection: EditSlotCollection): string {
  if (chip === 'CUSTOM') return 'CUSTOM_HOURS'
  if (chip === 'FULL DAY') return collection === 'managerSiteBookings' ? 'FULL_DAY' : 'FULL DAY'
  return chip
}

/**
 * The slot fields a save writes; a null time is a field to remove.
 *
 * - Custom: the clock times and the "No unpaid break" choice on screen (`times`).
 * - AM / PM: no clock times and `isBreakRemoved` false (a named half never takes the break, §4.3).
 * - Full day: no clock times, and `isBreakRemoved` false unless the screen itself shows the break choice for a Full day
 *   and passes it (`fullDayBreakRemoved`).
 * - A stored word that is none of the chips (Evening, Overtime) is written back exactly as stored — word, times and
 *   break — while neither the slot nor the times changed and the booking stays in its collection. `timesChanged` is the
 *   screen's own answer; when missing, `times` are compared with `openedTimes` (from `editSlotChoices`).
 *
 * Custom times are checked with `customHoursTimesError` before this is called.
 */
export function editSlotSave(input: {
  chip: EditSlotChoice
  collection: EditSlotCollection
  times: { workStartTime: string; workEndTime: string; isBreakRemoved: boolean }
  fullDayBreakRemoved?: boolean | null
  timesChanged?: boolean | null
  openedTimes?: { start: string; end: string } | null
  stored?: {
    collection: EditSlotCollection
    timeSlot?: string | null
    workStartTime?: string | null
    workEndTime?: string | null
    isBreakRemoved?: boolean | null
  } | null
}): { timeSlot: string; workStartTime: string | null; workEndTime: string | null; isBreakRemoved: boolean } {
  const { chip, collection, times, stored } = input
  const timesChanged =
    input.timesChanged ??
    Boolean(input.openedTimes && (input.openedTimes.start !== times.workStartTime || input.openedTimes.end !== times.workEndTime))
  if (
    stored?.timeSlot &&
    !editSlotWordKnown(stored.timeSlot) &&
    stored.collection === collection &&
    !timesChanged &&
    chip === editSlotSelected(stored.timeSlot, stored)
  ) {
    return {
      timeSlot: stored.timeSlot,
      workStartTime: stored.workStartTime || null,
      workEndTime: stored.workEndTime || null,
      isBreakRemoved: stored.isBreakRemoved === true,
    }
  }
  const timeSlot = editSlotWord(chip, collection)
  if (chip === 'CUSTOM') {
    return { timeSlot, workStartTime: times.workStartTime, workEndTime: times.workEndTime, isBreakRemoved: times.isBreakRemoved }
  }
  return { timeSlot, workStartTime: null, workEndTime: null, isBreakRemoved: chip === 'FULL DAY' && input.fullDayBreakRemoved === true }
}
