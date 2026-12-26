/**
 * Rulebook 1.144.0 §4.3 (P74): the slot choice on an Edit booking screen, and what a save writes for it.
 *
 * Moved from web's Daily Overview booking sheet (`lib/daily-overview/bookingSheetSlot.ts`, owner bug 23 Nov) unchanged.
 * The chips are the day's own (`allowedTimeSlotsOnDay`: Full day and Custom Monday–Friday, Custom on Saturday and
 * Sunday) plus the slot the booking already stores, which is never rewritten by opening the screen. 1.160.0 (owner
 * 23 Dec): nor by saving it — a save whose hours were not changed keeps the stored slot, times and break exactly.
 */
import { allowedTimeSlotsOnDay, customHoursPrefillForDays, type BookingSlotChoice } from './bookingSlots'
import { formatClockMinutes, namedSlotKind, slotInterval } from './engine'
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

/** The booking as stored, for `editSlotSave`: only its hours. */
export type EditSlotStored = {
  collection: EditSlotCollection
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
}

export type EditSlotSaveInput = {
  chip: EditSlotChoice
  collection: EditSlotCollection
  times: { workStartTime: string; workEndTime: string; isBreakRemoved: boolean }
  fullDayBreakRemoved?: boolean | null
  timesChanged?: boolean | null
  openedTimes?: { start: string; end: string } | null
  stored?: EditSlotStored | null
}

/** The stored slot word; a booking stored with none reads as Full day, as the booking readers read it. */
const storedSlotWord = (stored: EditSlotStored): string => (stored.timeSlot?.trim() ? stored.timeSlot : editSlotWord('FULL DAY', stored.collection))

/** What differs on screen from what it opened with: another chip, the times, the "No unpaid break" choice. */
function editSlotChange(input: EditSlotSaveInput): { chip: boolean; times: boolean; break: boolean } {
  const { chip, times, stored } = input
  if (!stored || chip !== editSlotSelected(stored.timeSlot, stored)) return { chip: true, times: true, break: true }
  const opened =
    input.openedTimes ?? (stored.workStartTime && stored.workEndTime ? { start: stored.workStartTime, end: stored.workEndTime } : null)
  const timesDiffer = opened ? opened.start !== times.workStartTime || opened.end !== times.workEndTime : chip === 'CUSTOM'
  // A Full day screen that shows its own break choice is judged on that one; every other on the custom hours' choice.
  const breakRemoved = chip === 'FULL DAY' && input.fullDayBreakRemoved != null ? input.fullDayBreakRemoved : times.isBreakRemoved
  return { chip: false, times: input.timesChanged ?? timesDiffer, break: breakRemoved !== (stored.isBreakRemoved === true) }
}

/**
 * Whether the person changed the booking's hours on the Edit booking screen (rulebook 1.160.0 §4.3, owner 23 Dec).
 *
 * Another chip is a change; tapping the chip already selected, or picking another and coming back, is not. The times
 * and "No unpaid break" on screen count whatever chip is selected: times typed or a break switched under Custom are
 * still a change after going back to a named slot. They are compared with what the screen opened on (`openedTimes`,
 * else the stored times; `timesChanged` is the screen's own answer when it has one) and with the stored break, so
 * picking a chip must not itself alter the times or the break kept behind it. A Full day's own break choice
 * (`fullDayBreakRemoved`) is the one compared on a screen that shows it. A job, status, note, person or overtime rate
 * is never a change of hours. A booking stored with no slot word reads as Full day.
 */
export function editSlotHoursChanged(input: EditSlotSaveInput): boolean {
  const change = editSlotChange(input)
  return change.chip || change.times || change.break
}

/**
 * The slot fields a save writes; a null time is a field to remove.
 *
 * - **Hours not changed** (`editSlotHoursChanged`, 1.160.0): the stored slot, start, finish and "No unpaid break",
 *   exactly as stored, so the pay cannot change. Moving to the other collection keeps them too, with that collection's
 *   own word for the slot; Evening and Overtime have none on the manager schedule and go there as the chip on screen.
 * - A named slot whose break alone was changed: the stored slot and times, and the new break. Only a Full day screen
 *   that shows its own break choice can remove it (`fullDayBreakRemoved`); switched on under Custom, it stays off.
 * - Custom: the clock times and the "No unpaid break" choice on screen (`times`). 1.188.0: an Evening or Overtime
 *   stored with its times shows as Custom; when only its break was changed it keeps its word and times.
 * - The same named slot after the times on screen were changed: no clock times; the break as stored unless it was
 *   changed too.
 * - Another named slot: no clock times, and `isBreakRemoved` false (a named half never takes the break, §4.3) unless it
 *   is a Full day and the screen passes its break choice (`fullDayBreakRemoved`).
 *
 * `hoursChanged` false means the save leaves these four fields out: nothing about the hours is written.
 *
 * Custom times are checked with `customHoursTimesError` before this is called.
 */
export function editSlotSave(input: EditSlotSaveInput): {
  timeSlot: string
  workStartTime: string | null
  workEndTime: string | null
  isBreakRemoved: boolean
  hoursChanged: boolean
} {
  const { chip, collection, times, stored } = input
  const change = editSlotChange(input)
  const changed = change.chip || change.times || change.break
  const moved = Boolean(stored && stored.collection !== collection)
  const word = editSlotWord(chip, collection)
  // Evening, Overtime or an unknown word is no chip: leaving it is another slot.
  const known = stored != null && editSlotWordKnown(storedSlotWord(stored))
  const breakRemoved =
    !change.chip && !change.break && known ? stored.isBreakRemoved === true : chip === 'FULL DAY' && input.fullDayBreakRemoved === true
  if (stored && (!changed || (chip !== 'CUSTOM' && !change.chip && !change.times)) && (!moved || known)) {
    return {
      timeSlot: moved ? word : storedSlotWord(stored),
      workStartTime: stored.workStartTime || null,
      workEndTime: stored.workEndTime || null,
      isBreakRemoved: changed ? breakRemoved : stored.isBreakRemoved === true,
      hoursChanged: changed,
    }
  }
  const evening = stored != null && ['EVENING', 'OVERTIME'].includes(namedSlotKind(stored.timeSlot))
  if (stored && chip === 'CUSTOM' && evening && !moved && !change.chip && !change.times) {
    // Point 145: an Evening or Overtime with its times, only the break changed: it keeps its word.
    return { timeSlot: storedSlotWord(stored), workStartTime: stored.workStartTime || null, workEndTime: stored.workEndTime || null, isBreakRemoved: times.isBreakRemoved, hoursChanged: true }
  }
  if (chip === 'CUSTOM') {
    return { timeSlot: word, workStartTime: times.workStartTime, workEndTime: times.workEndTime, isBreakRemoved: times.isBreakRemoved, hoursChanged: changed }
  }
  return { timeSlot: word, workStartTime: null, workEndTime: null, isBreakRemoved: breakRemoved, hoursChanged: changed }
}

/**
 * The hours the lunch warning (`customHoursBreakWarning`) is asked about on an Edit booking screen: `hours` is what
 * `editSlotSave` answered, `chip` and `hoursChanged` as there. Hours changed under Custom are custom hours to it, also when only the break of an Evening or
 * Overtime was changed and the save keeps that word. Hours nobody changed are asked about as stored: an Evening never warns.
 */
export function editSlotBreakWarningHours<T extends { timeSlot: string }>(input: { chip: EditSlotChoice; hoursChanged: boolean; hours: T }): T {
  return input.hoursChanged && input.chip === 'CUSTOM' ? { ...input.hours, timeSlot: editSlotWord('CUSTOM', 'bookings') } : input.hours
}

/**
 * The hours of an edit on a screen with a start and a finish only — a sub contractor booking, which has no slot choice
 * and no unpaid break (rulebook 1.160.0 §4.3). The times it opened on → the booking's hours exactly as stored
 * (`editSlotSave`), a Full day still a Full day. Other times → custom hours with no unpaid break, as a new one is saved.
 */
export function editHoursOnlySave(input: {
  times: { start: string; end: string }
  openedTimes: { start: string; end: string }
  stored: Omit<EditSlotStored, 'collection'>
}): ReturnType<typeof editSlotSave> {
  const { times, openedTimes } = input
  const stored: EditSlotStored = { ...input.stored, collection: 'bookings' }
  const touched = times.start !== openedTimes.start || times.end !== openedTimes.end
  return editSlotSave({
    chip: touched ? 'CUSTOM' : editSlotSelected(stored.timeSlot, stored),
    collection: 'bookings',
    times: { workStartTime: times.start, workEndTime: times.end, isBreakRemoved: touched || stored.isBreakRemoved === true },
    openedTimes,
    stored,
  })
}
