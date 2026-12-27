import { overtimeMultiplierMoveFields } from '@/lib/canonical'

/**
 * The overtime rate in a save of the Daily Overview booking sheet (`overtimeMultiplierMoveFields`, §25).
 * `opened` is the booking's own rate when the sheet opened, `now` the one stored at this moment and `chosen` the one on
 * screen. An update of the same booking sends a rate only when it was changed here, so a rate somebody else saved in
 * the meantime stays. A move writes a new booking, which carries the rate chosen here, else the one stored now.
 */
export function bookingSheetRateFields(input: {
  opened: number | null
  now: number | null
  chosen: number | null
  organizationMultiplier: number
  newDocument: boolean
}): { otMultiplierOverride?: number | null } {
  const { opened, now, organizationMultiplier, newDocument } = input
  const chosen = newDocument && input.chosen === opened ? now : input.chosen
  return overtimeMultiplierMoveFields({ stored: opened, chosen, organizationMultiplier, newDocument })
}
