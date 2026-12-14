/**
 * Rulebook 1.124.0 §9 (Android P57): a person's own changes to an annual leave record — asking to cancel approved
 * leave, and changing a record between full day and half day — and the allowance check before a change to a longer
 * day. Both stay online only (owner decision 14 Dec: `annual_leave.cancel_request`, `annual_leave.change_slot`). Before
 * 1.124.0 they lived in iOS Swift (`HolidayStore.requestCancellation`, `AnnualLeavePolicy
 * .validateTimeSlotIncreaseAgainstAllowance`).
 */
import { annualLeaveBalance, type AnnualLeaveBalanceInput, type LeaveDayRecord } from './annualLeaveBalance'
import { leaveAllowanceDaysText, leaveYearLabel } from './leaveRequestCheck'
import { leaveRecordDayKeys, normalizeHolidayTimeSlot } from './leaveRequests'

const EPSILON = 0.001

/**
 * The partial update asking to cancel approved leave: `cancellationRequestedAt` (a Timestamp of `requestedAtMs`, the
 * moment the person asked, as iOS writes it) and `cancellationRequestedByUserId`, plus write metadata. Null without a
 * user or a time.
 */
export function holidayCancellationRequestWriteFields(input: {
  requestedByUserId?: unknown
  requestedAtMs?: unknown
}): { set: Record<string, unknown>; timestampFields: string[]; withWriteMetadata: true } | null {
  const userId = typeof input?.requestedByUserId === 'string' ? input.requestedByUserId.trim() : ''
  const at = input?.requestedAtMs
  if (!userId || typeof at !== 'number' || !Number.isFinite(at)) return null
  return {
    set: { cancellationRequestedAt: at, cancellationRequestedByUserId: userId },
    timestampFields: ['cancellationRequestedAt'],
    withWriteMetadata: true,
  }
}

/**
 * The partial update changing a record's slot (`FULL DAY` | `AM` | `PM`): `{ set: { timeSlot } }` plus write metadata;
 * null when the slot does not change or the new one is not a leave slot.
 */
export function holidaySlotChangeWriteFields(input: {
  storedTimeSlot?: unknown
  newTimeSlot?: unknown
}): { set: { timeSlot: string }; withWriteMetadata: true } | null {
  const raw = String(input?.newTimeSlot ?? '').trim().toUpperCase()
  if (!['FULL DAY', 'FULL_DAY', 'AM', 'PM'].includes(raw)) return null
  const next = normalizeHolidayTimeSlot(input.newTimeSlot)
  if (next === normalizeHolidayTimeSlot(input.storedTimeSlot)) return null
  return { set: { timeSlot: next }, withWriteMetadata: true }
}

export const LEAVE_YEAR_UNKNOWN_MESSAGE = 'Could not determine your leave year for this booking.'

/** The refusal when a longer day needs more than is left in a leave year (iOS wording). */
export function leaveSlotIncreaseRefusalText(yearLabel: string, remaining: number, extra: number, newTimeSlot: string): string {
  return `In ${yearLabel} you have ${leaveAllowanceDaysText(remaining)} days of annual leave left; changing to ${newTimeSlot} would need ${leaveAllowanceDaysText(extra)} more days than you have available.`
}

function slotDays(slot: string): number {
  return slot === 'FULL DAY' ? 1 : 0.5
}

/**
 * Before a record changes from a half day to a full day: null when allowed, else the refusal text. The extra is
 * (new − old day value) × the record's leave days in each leave year — `leaveRecordDayKeys` (weekends and the given
 * bank holidays inside a multi-day record are not leave days, §9). Before 1.124.0 the iPhone counted every calendar
 * day, weekends included; the rulebook's leave days win. A year with no allowance, or no remaining figure, is not
 * checked. `records` are the person's leave records (this one included, at its stored slot), `balance` as
 * `leaveRequestCheck` takes it.
 */
export function leaveSlotIncreaseCheck(input: {
  /** The record as `parseHolidayDocument` reads it (organisation-zone day keys). */
  record: { startDayKey: string; endDayKey?: string | null; timeSlot?: unknown }
  newTimeSlot: unknown
  records: ReadonlyArray<LeaveDayRecord>
  balance: Omit<AnnualLeaveBalanceInput, 'onDayKey' | 'bookings'>
}): string | null {
  const oldSlot = normalizeHolidayTimeSlot(input?.record?.timeSlot)
  const newSlot = normalizeHolidayTimeSlot(input?.newTimeSlot)
  const delta = slotDays(newSlot) - slotDays(oldSlot)
  if (delta <= EPSILON) return null
  const balanceInput = input.balance || ({} as Omit<AnnualLeaveBalanceInput, 'onDayKey' | 'bookings'>)
  const days = leaveRecordDayKeys(input.record, balanceInput.timeZone, balanceInput.nonWorkingDayKeys)
  if (days.length === 0) return LEAVE_YEAR_UNKNOWN_MESSAGE
  const records = [...(input.records || [])]
  const years = new Map<string, { onDayKey: string; extra: number }>()
  for (const dayKey of days) {
    const balance = annualLeaveBalance({ ...balanceInput, onDayKey: dayKey, bookings: records })
    const entry = years.get(balance.yearKey) || { onDayKey: dayKey, extra: 0 }
    entry.extra += delta
    years.set(balance.yearKey, entry)
  }
  for (const [, entry] of [...years.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const balance = annualLeaveBalance({ ...balanceInput, onDayKey: entry.onDayKey, bookings: records })
    if (!balance.hasAllowance || balance.remaining == null) continue
    if (entry.extra > balance.remaining + EPSILON) {
      return leaveSlotIncreaseRefusalText(leaveYearLabel(balance.startDayKey, balance.endDayKey), balance.remaining, entry.extra, newSlot)
    }
  }
  return null
}
