'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useMemo, useState } from 'react'
import { deleteBookingWithTombstone } from '@/lib/bookings/bookingTombstoneWrite'
import { auth, db } from '@/lib/firebase/config'
import { updateSubcontractorBooking } from '@/lib/subcontractors/subcontractorBookingWrite'
import { idsMatch, subcontractorBookingPeopleWriteFields } from '@/lib/subcontractors/bookingPeople'
import { HoursBreakdownCard } from '@/components/schedule/HoursBreakdownCard'
import { HoursTimelinePicker } from '@/components/scheduling/HoursTimelinePicker'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import type { Subcontractor } from '@/types'
import { customHoursTimesError, editHoursOnlySave } from '@/lib/canonical'
import { hoursBreakdownForDates, storedBookingTimesForDate } from '@/lib/scheduling/bookingSlotRules'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type DiarySubBooking = {
  id: string
  subcontractorId: string
  date: Date
  timeSlot: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved?: boolean
  bookedContactIds?: string[]
  bookedOperativeNames?: string[]
  /** The job the booking is on (1.11.0: its `jobCollection` is written with an edit). */
  projectId?: string
}

export function SubcontractorBookingEditSheet({
  organizationId,
  booking,
  subcontractor,
  payroll = DEFAULT_PAYROLL_POLICY,
  onSaved,
  onClose,
}: {
  organizationId: string
  booking: DiarySubBooking
  subcontractor: Subcontractor | null
  payroll?: OrgPayrollTimePolicy
  onSaved: (next: DiarySubBooking | 'deleted') => void
  onClose: () => void
}) {
  // Rulebook 1.160.0 (`editSlotChoices`): a stored AM or PM opens on its own half, so choosing the whole day is a change.
  const [openedTimes] = useState(() => storedBookingTimesForDate(booking, payroll))
  const [workStartTime, setWorkStartTime] = useState(openedTimes.start)
  const [workEndTime, setWorkEndTime] = useState(openedTimes.end)
  const [selectedIds, setSelectedIds] = useState<string[]>(booking.bookedContactIds || [])
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const firmName = subcontractor?.name?.trim() || 'Sub contractor'

  // Rulebook 1.160.0 `editHoursOnlySave`: times left as they opened keep the booking's own hours (a Full day stays one);
  // other times are custom hours with no unpaid break.
  const { hoursChanged, hours } = useMemo(() => {
    const saved = editHoursOnlySave({ times: { start: workStartTime, end: workEndTime }, openedTimes, stored: booking })
    return {
      hoursChanged: saved.hoursChanged,
      hours: {
        timeSlot: saved.timeSlot,
        workStartTime: saved.workStartTime ?? undefined,
        workEndTime: saved.workEndTime ?? undefined,
        isBreakRemoved: saved.isBreakRemoved,
      },
    }
  }, [workStartTime, workEndTime, openedTimes, booking])

  // Rulebook 1.69.0 (`bookingHoursBreakdownDays`): the Hours breakdown box, as it will be saved.
  const breakdown = useMemo(
    () =>
      hoursBreakdownForDates(
        [booking.date],
        hours,
        payroll
      ),
    [hours, payroll, booking.date]
  )

  // Rulebook 1.126.0 `customHoursTimesError` (the picker shows the message). Unchanged overnight times still save.
  const hoursValid = !hoursChanged || customHoursTimesError(workStartTime, workEndTime) === null

  const toggleContact = (id: string) => {
    setSelectedIds((current) => (current.some((entry) => idsMatch(entry, id)) ? current.filter((entry) => !idsMatch(entry, id)) : [...current, id]))
  }

  const save = async () => {
    if (!db || !hoursValid) return
    setSaving(true)
    setError(null)
    try {
      // Rulebook 1.160.0: the same people are not written, so no name on the booking is lost.
      const people = subcontractorBookingPeopleWriteFields(selectedIds, subcontractor, booking)
      const changedHours = hoursChanged ? hours : {}
      const next: DiarySubBooking = {
        ...booking,
        ...changedHours,
        ...people,
      }
      await updateSubcontractorBooking(
        db,
        organizationId,
        booking.id,
        {
          ...changedHours,
          ...people,
        },
        { userId: auth?.currentUser?.uid ?? null },
        booking.projectId
      )
      onSaved(next)
      feedback('bookingEdited')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not update this booking'))
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    if (!db) return
    setSaving(true)
    setError(null)
    try {
      // Rulebook 1.10.0: subcontractor bookings are tombstoned like labour and manager bookings (§2).
      await deleteBookingWithTombstone(db, { organizationId, collection: 'subcontractorBookings', bookingId: booking.id })
      onSaved('deleted')
      feedback('bookingDeleted')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not delete this booking'))
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Edit booking</p>
              <p className="mt-1 text-base font-semibold text-slate-900">{firmName}</p>
              <p className="text-sm text-slate-500">{booking.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: organizationZoneOr() })}</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="Close">
              ✕
            </button>
          </div>
        </div>
        <div className="space-y-4 px-5 py-4">
          {error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p> : null}
          {subcontractor && subcontractor.contacts.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600">Operatives on site</p>
              <p className="text-xs text-slate-500">Select who from {firmName} is booked. Leave none selected for the whole firm.</p>
              {subcontractor.contacts.map((contact) => {
                const on = selectedIds.some((id) => idsMatch(id, contact.id))
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => toggleContact(contact.id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left ${on ? 'border-violet-400 bg-violet-50' : 'border-slate-200'}`}
                  >
                    <span>
                      <span className="block text-sm font-medium text-slate-900">{contact.name}</span>
                      {contact.email ? <span className="block text-xs text-slate-500">{contact.email}</span> : null}
                    </span>
                    <span className="text-xs font-semibold text-violet-700">{on ? 'On' : 'Off'}</span>
                  </button>
                )
              })}
            </div>
          ) : null}
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Start and finish</p>
            <HoursTimelinePicker
              start={workStartTime}
              end={workEndTime}
              // The break as it will be saved, so the line under the timeline and the Hours breakdown say the same paid hours:
              // an untouched Full day keeps its unpaid break, changed times have none.
              breakRemoved={hours.isBreakRemoved === true}
              policy={payroll}
              date={booking.date}
              showBreak={false}
              showBreakdown={false}
              onStart={setWorkStartTime}
              onEnd={setWorkEndTime}
              onBreak={() => {}}
            />
          </div>
          <HoursBreakdownCard breakdown={breakdown} />
        </div>
        <div className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4">
          <button
            type="button"
            disabled={saving || !hoursValid}
            onClick={() => void save()}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void remove()}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${confirmDelete ? 'bg-red-600 text-white' : 'border border-red-200 bg-red-50 text-red-700'}`}
          >
            {confirmDelete ? 'Confirm delete booking' : 'Delete booking'}
          </button>
        </div>
      </div>
    </div>
  )
}
