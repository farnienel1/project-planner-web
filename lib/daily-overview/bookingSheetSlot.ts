/**
 * The Daily Overview booking sheet's slot choice (owner bug 23 Nov: a weekday Full day could not be chosen, and
 * saving a Full day booking turned it into Custom).
 *
 * Rulebook 1.144.0 §4.3 (P74): the rule moved to `lib/canonical/editBookingSlot.ts` (`editSlotSelected`,
 * `editSlotChips`, `editSlotSave`). This file only turns the sheet's Date into the organisation's day, and a field to
 * remove (null) into undefined.
 */
import { editSlotWord, editSlotChips, editSlotSave, editSlotSelected, type EditSlotChoice, type EditSlotCollection } from '@/lib/canonical'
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

/** The slot fields an edit writes (`editSlotSave`); `stored` is the booking as loaded, `hoursTouched` the person's own change. */
export function sheetSlotWriteFields(
  choice: EditSlotChoice,
  collection: EditSlotCollection,
  hours: { workStartTime: string; workEndTime: string; isBreakRemoved: boolean },
  stored?: {
    collection: EditSlotCollection
    timeSlot?: string | null
    workStartTime?: string | null
    workEndTime?: string | null
    isBreakRemoved?: boolean
    hoursTouched?: boolean
  }
): { timeSlot: string; workStartTime: string | undefined; workEndTime: string | undefined; isBreakRemoved: boolean } {
  const { hoursTouched, ...booking } = stored ?? {}
  const saved = editSlotSave({
    chip: choice,
    collection,
    times: hours,
    timesChanged: hoursTouched === true,
    stored: stored ? { ...booking, collection: stored.collection } : null,
  })
  return { ...saved, workStartTime: saved.workStartTime ?? undefined, workEndTime: saved.workEndTime ?? undefined }
}
