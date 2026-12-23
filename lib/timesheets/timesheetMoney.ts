import { TIMESHEET_ENTRY_AMOUNT_MAX } from '@/lib/canonical/timesheetAmountEdit'
import { parseBoundedNumber } from '@/lib/security/boundedValue'

/** iOS TimesheetManagerAmountEditSheet — Save accepts 0. The person's own amount is the rulebook's `timesheetEntryAmount`. */
export function parseTimesheetManagerAmount(text: string): number | null {
  const cleaned = text.replace(/£/g, '').replace(/,/g, '').trim()
  if (!cleaned) return null
  return parseBoundedNumber(cleaned, { min: 0, max: TIMESHEET_ENTRY_AMOUNT_MAX })
}
