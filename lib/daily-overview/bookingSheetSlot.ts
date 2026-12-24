/**
 * The slot choice of web's Edit booking screens: the Daily Overview booking sheet, and `BookingEditSheet` in Scheduling
 * and My Schedule (owner bug 23 Nov: a weekday Full day could not be chosen, and saving a Full day booking turned it
 * into Custom).
 *
 * Rulebook 1.144.0 §4.3 (P74): the rule moved to `lib/canonical/editBookingSlot.ts` (`editSlotSelected`,
 * `editSlotChips`, `editSlotSave`). This file only turns the sheet's Date into the organisation's day, and a field to
 * remove (null) into undefined.
 */
import { editSlotWord, editSlotChips, editSlotSave, editSlotSelected, type EditSlotChoice, type EditSlotCollection, type EditSlotStored } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'

/** The stored slot as the sheet's choice (`editSlotSelected`). */
export function sheetSlotChoiceFromRaw(
  raw: string | null | undefined,
  times?: { workStartTime?: string | null; workEndTime?: string | null }
): EditSlotChoice {
  return editSlotSelected(raw, times)
}

/** The slot buttons offered on that day: the rulebook's day slots plus the booking's own stored slot. */
export function sheetSlotOptions(date: Date | string | number, stored: EditSlotChoice) {
  const zone = organizationZoneOr()
  return editSlotChips(dayKeyInZone(new Date(date), zone), stored, zone)
}

export type SheetBookingCollection = EditSlotCollection

/** The stored slot word for a choice in a collection. */
export const sheetTimeSlotWord = editSlotWord

/** What an Edit booking screen shows and writes for the hours. A time to remove is undefined. */
export type SheetSlotSave = {
  shown: { timeSlot: string; workStartTime: string | undefined; workEndTime: string | undefined; isBreakRemoved: boolean }
  /** Spread into the save: the four fields, or nothing at all when the hours were not changed (1.160.0). */
  write: { timeSlot?: string; workStartTime?: string; workEndTime?: string; isBreakRemoved?: boolean }
  hoursChanged: boolean
}

/**
 * Rulebook 1.160.0 §4.3 (`editSlotSave`): the hours of an edit. `stored` is the booking as loaded (null for a new one),
 * `openedTimes` the times the screen opened on. An unchanged booking is not written; one moving to the other
 * collection carries its stored hours.
 */
export function sheetSlotSave(input: {
  choice: EditSlotChoice
  collection: EditSlotCollection
  times: { workStartTime: string; workEndTime: string; isBreakRemoved: boolean }
  openedTimes?: { start: string; end: string } | null
  stored?: EditSlotStored | null
}): SheetSlotSave {
  const { hoursChanged, ...saved } = editSlotSave({
    chip: input.choice,
    collection: input.collection,
    times: input.times,
    openedTimes: input.openedTimes,
    stored: input.stored,
  })
  const shown = { ...saved, workStartTime: saved.workStartTime ?? undefined, workEndTime: saved.workEndTime ?? undefined }
  const keep = !hoursChanged && input.stored?.collection === input.collection
  return { shown, write: keep ? {} : shown, hoursChanged }
}
