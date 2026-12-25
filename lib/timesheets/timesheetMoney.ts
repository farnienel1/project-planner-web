import { TIMESHEET_ENTRY_AMOUNT_MAX } from '@/lib/canonical/timesheetAmountEdit'
import { typedMoney } from '@/lib/canonical/typedMoney'

/** iOS TimesheetManagerAmountEditSheet — Save accepts 0. The person's own amount is the rulebook's `timesheetEntryAmount`. */
export function parseTimesheetManagerAmount(text: string): number | null {
  const { amount } = typedMoney(text)
  return amount != null && amount <= TIMESHEET_ENTRY_AMOUNT_MAX ? amount : null
}
