'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useMemo, useState } from 'react'
import { allReplacedBookings, useBookingConflictGate, type BookingSlotConflictCheck } from '@/components/scheduling/BookingConflictRows'
import type { BookingReplaceOptions } from '@/lib/stores/bookingStore'
import type { Booking } from '@/types'
import { customHoursTimesError, editSlotBreakWarningHours } from '@/lib/canonical'
import type { ScheduleSlotChoice } from '@/lib/scheduling/scheduleUtils'
import { sheetSlotChoiceFromRaw, sheetSlotOptions, sheetSlotSave } from '@/lib/daily-overview/bookingSheetSlot'
import { HoursTimelinePicker } from '@/components/scheduling/HoursTimelinePicker'
import { HoursBreakdownCard } from '@/components/schedule/HoursBreakdownCard'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import {
  bookingDayKey,
  confirmCustomHoursBreak,
  customHoursPrefillForDate,
  hoursBreakdownForDates,
  weekendNotesForDates,
} from '@/lib/scheduling/bookingSlotRules'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { OvertimeRateField } from '@/components/overtime/OvertimeRateField'
import { feedback } from '@/lib/feedbackSounds/feedback'

export function BookingEditSheet({
  booking: liveBooking,
  operativeName,
  projectName,
  onSave,
  onDelete,
  onClose,
  saving,
  payroll = DEFAULT_PAYROLL_POLICY,
  conflictsFor,
  allowReplace = false,
}: {
  booking: Booking
  operativeName: string
  projectName: string
  onSave: (updates: Partial<Booking>, options?: BookingReplaceOptions) => Promise<void>
  /**
   * Deletes the booking with its tombstone. Pass it only when `bookingRemoveAction` is `delete` (rulebook §2, 1.33.0:
   * there is no cancel); without it the sheet offers no remove button.
   */
  onDelete?: () => Promise<void>
  onClose: () => void
  saving?: boolean
  payroll?: OrgPayrollTimePolicy
  /** Rulebook 1.16.0: annual leave (and double bookings) on the day for this slot, asked before saving. */
  conflictsFor?: BookingSlotConflictCheck
  /**
   * Rulebook 1.41.0 §5: offer Replace on the orange row (when `bookingReplaceOffer` allows it); the chosen bookings
   * reach `onSave` as `options.replaces`, written in the same batch. Off for callers that do not pass them on.
   */
  allowReplace?: boolean
}) {
  const conflictGate = useBookingConflictGate()
  // The booking as this sheet opened it: a save sends only what was changed here. What somebody else saved meanwhile (a
  // note, the hours, the overtime rate) stays, also where the page hands the live booking in.
  const [booking] = useState(liveBooking)
  // Rulebook 1.17.0 §4.3: the live organisation document, so the weekend note, prefill and break check read the
  // working hours in effect on the booking day (`effectivePayrollTimePolicy` in bookingSlotRules).
  useOrganizationDocument()
  // Rulebook 1.144.0 / 1.160.0 §4.3 (`editSlotSelected`, `editSlotSave`), as the Daily Overview booking sheet: Evening
  // and Overtime are never read as Full day over their times, and hours nobody changed are kept exactly as stored.
  const storedChoice = sheetSlotChoiceFromRaw(booking.timeSlot, booking)
  const [slot, setSlot] = useState<ScheduleSlotChoice>(storedChoice)
  // Rulebook 1.13.0 (Q2): a weekend day opens custom hours with that day's window (`weekendCustomHoursDefault`).
  const prefill = customHoursPrefillForDate(booking.date, payroll)
  const [openedTimes] = useState({ start: booking.workStartTime || prefill.start, end: booking.workEndTime || prefill.end })
  const [workStartTime, setWorkStartTime] = useState(openedTimes.start)
  const [workEndTime, setWorkEndTime] = useState(openedTimes.end)
  const [breakRemoved, setBreakRemoved] = useState(booking.isBreakRemoved === true)
  // The break as the sheet opened: a change made elsewhere while it is open is not this person's change.
  const [openedBreakRemoved] = useState(booking.isBreakRemoved === true)
  const [notes, setNotes] = useState(booking.notes || '')
  // Rulebook 1.29.0 §25: the booking's own overtime rate (`otMultiplierOverride`; null = the organisation's).
  const storedRate = typeof booking.otMultiplierOverride === 'number' ? booking.otMultiplierOverride : null
  const [overtimeRate, setOvertimeRate] = useState<number | null>(storedRate)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Rulebook 1.69.0 (`bookingHoursBreakdownDays`): the Hours breakdown box for the slot and times on screen, under the
  // working hours in effect on the booking day, with the booking's own overtime rate (null = the organisation's).
  const hours = useMemo(() => {
    const collection = booking.source === 'manager' ? ('managerSiteBookings' as const) : ('bookings' as const)
    return sheetSlotSave({
      choice: slot,
      collection,
      times: { workStartTime, workEndTime, isBreakRemoved: breakRemoved },
      openedTimes,
      stored: booking.id
        ? {
            collection,
            timeSlot: booking.timeSlot,
            workStartTime: booking.workStartTime,
            workEndTime: booking.workEndTime,
            isBreakRemoved: openedBreakRemoved,
          }
        : null,
    })
  }, [booking, slot, workStartTime, workEndTime, breakRemoved, openedBreakRemoved, openedTimes])
  const breakdown = useMemo(
    () => hoursBreakdownForDates([booking.date], { ...hours.shown, otMultiplierOverride: overtimeRate }, payroll),
    [booking.date, hours, overtimeRate, payroll]
  )

  // Rulebook 1.13.0 (Q2): Saturday and Sunday are custom hours only; a stored weekend FULL DAY / AM / PM is kept and shown.
  const slotOptions = sheetSlotOptions(booking.date, storedChoice)
  const weekendNotes = weekendNotesForDates([booking.date], payroll)

  const handleSave = async () => {
    setError(null)
    // Rulebook 1.126.0 `customHoursTimesError`. A stored overnight booking whose times are not changed still saves.
    const timesChanged = !booking.id || workStartTime !== booking.workStartTime || workEndTime !== booking.workEndTime
    const timesError = slot === 'CUSTOM' && timesChanged ? customHoursTimesError(workStartTime, workEndTime) : null
    if (timesError) {
      setError(timesError)
      return
    }
    // 1.13.0 lunch warning (`customHoursBreakWarning`), as the Daily Overview sheet: never for an Evening or Overtime
    // booking nobody changed, which is not saved as custom hours.
    if (!confirmCustomHoursBreak(payroll, booking.date, editSlotBreakWarningHours({ chip: slot, hoursChanged: hours.hoursChanged, hours: hours.shown }))) return
    // 1.16.0 (§5): tick to book anyway, or ✕ to drop the day — dropping the only day saves nothing.
    // An edit asks only when it moves the booking's time (a notes-only save of a booking already on leave does not).
    const slotChanged =
      hours.hoursChanged &&
      (slot !== storedChoice ||
        (hours.shown.workStartTime || '') !== (booking.workStartTime || '') ||
        (hours.shown.workEndTime || '') !== (booking.workEndTime || ''))
    const isNew = !booking.id
    const rows = conflictsFor && (slotChanged || isNew) ? conflictsFor(hours.shown) : []
    const choices = allowReplace ? await conflictGate.choose(rows) : await conflictGate.check(rows).then((dropped) => (dropped ? { dropped, replaced: new Map() } : null))
    if (choices === null) return
    const dropped = choices.dropped
    if (dropped.size > 0) {
      onClose()
      return
    }
    try {
      await onSave({
        // The four hours fields, or none of them when the hours were not changed (a parent spreads what it is given).
        ...hours.write,
        ...(isNew || notes !== (booking.notes || '') ? { notes } : {}),
        // Only when changed: a number sets it, null removes it (the converter deletes the field); untouched keeps it.
        ...(overtimeRate !== storedRate ? { otMultiplierOverride: overtimeRate } : {}),
      }, { replaces: allReplacedBookings(choices) })
      onClose()
      // Feedback sounds: the sheet plays for every parent (they never play themselves).
      feedback(isNew ? 'bookingSaved' : 'bookingEdited')
    } catch (e) {
      setError(plainErrorMessage(e, 'Failed to save booking'))
      feedback('actionRefused')
    }
  }

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setError(null)
    try {
      if (onDelete) await onDelete()
      onClose()
      if (onDelete) feedback('bookingDeleted')
    } catch (e) {
      setError(plainErrorMessage(e, 'Failed to delete booking'))
      feedback('actionRefused')
    }
  }
  const showRemove = Boolean(onDelete)

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      {conflictGate.dialog}
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Edit booking</p>
              <p className="mt-1 text-base font-semibold text-slate-900">{projectName}</p>
              <p className="text-sm text-slate-500">{operativeName}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="space-y-4 px-5 py-4">
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Time slot</label>
            <select
              aria-label="Time slot"
              value={slot}
              onChange={(e) => setSlot(e.target.value as ScheduleSlotChoice)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {slotOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {weekendNotes.map((note) => (
              <p key={note} className="mt-1 text-xs text-slate-500">
                {note}
              </p>
            ))}
          </div>

          {slot === 'CUSTOM' && (
            <HoursTimelinePicker
              start={workStartTime}
              end={workEndTime}
              breakRemoved={breakRemoved}
              policy={payroll}
              date={new Date(booking.date)}
              showBreak
              otMultiplierOverride={overtimeRate}
              showBreakdown={false}
              onStart={setWorkStartTime}
              onEnd={setWorkEndTime}
              onBreak={setBreakRemoved}
            />
          )}

          {slot === 'CUSTOM' && booking.source !== 'manager' ? (
            <OvertimeRateField
              dayKey={bookingDayKey(booking.date)}
              timeSlot="CUSTOM_HOURS"
              workStartTime={workStartTime}
              workEndTime={workEndTime}
              isBreakRemoved={breakRemoved}
              value={overtimeRate}
              onChange={setOvertimeRate}
            />
          ) : null}

          <HoursBreakdownCard breakdown={breakdown} />

          {booking.source !== 'manager' ? (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Notes</label>
            <textarea
              aria-label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          {showRemove ? (
            <button
              type="button"
              disabled={saving}
              onClick={handleDelete}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${
                confirmDelete
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
              } disabled:opacity-50`}
            >
              {confirmDelete ? 'Confirm delete booking' : 'Delete booking'}
            </button>
          ) : null}
          {showRemove && confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              Keep booking
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
