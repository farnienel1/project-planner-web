'use client'

import { useMemo, useRef, useState } from 'react'
import { format } from 'date-fns'
import {
  SCHEDULE_CALENDAR_COPY,
  parsePayrollTimePolicyState,
  scheduleCalendarEvents,
  scheduleCalendarFileMessage,
  scheduleCalendarFileName,
  scheduleCalendarIcs,
  scheduleCalendarName,
  scheduleCalendarPackedEvent,
  scheduleCalendarResultMessage,
  type ScheduleCalendarDestination,
} from '@/lib/canonical'
import { calendarDayKey, organizationCalendarWeekEnd } from '@/lib/orgTime/organizationWeek'
import { useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import {
  calendarLabourRows,
  calendarManagerRows,
  downloadIcsFile,
  googleCalendarEventUrl,
  outlookWebEventUrl,
} from '@/lib/scheduling/bookingCalendarExport'
import type { Booking, Project } from '@/types'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'

/** The person's own bookings and the jobs they are on, as stored (`scheduleCalendarEvents` reads them). */
export type MyScheduleCalendarRows = {
  labour: Booking[]
  managerSchedule: ManagerSiteBooking[]
  jobs: Project[]
}

type AddWeekToCalendarButtonProps = {
  rows: MyScheduleCalendarRows
  weekStart: Date
  organizationId?: string
  organizationName?: string
  /** Used until the open organisation's live document has loaded. */
  payrollPolicy?: OrgPayrollTimePolicy
}

export function AddWeekToCalendarButton({
  rows,
  weekStart,
  organizationId,
  organizationName,
  payrollPolicy,
}: AddWeekToCalendarButtonProps) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const timeZone = useOrganizationTimeZone()
  const liveOrganization = useOrganizationDocument()
  const weekDayKey = calendarDayKey(weekStart)

  // Each booking is read under the working hours in effect on its own day, so the whole state goes in.
  const policyState = useMemo(
    () =>
      liveOrganization.data && (!organizationId || liveOrganization.organizationId === organizationId)
        ? parsePayrollTimePolicyState(liveOrganization.data, timeZone)
        : (payrollPolicy ?? null),
    [liveOrganization.data, liveOrganization.organizationId, organizationId, timeZone, payrollPolicy]
  )
  const { events, leftOutMessage } = useMemo(
    () =>
      scheduleCalendarEvents({
        labour: calendarLabourRows(rows.labour),
        managerSchedule: calendarManagerRows(rows.managerSchedule),
        places: rows.jobs.map((job) => ({ id: job.id, jobNumber: job.jobNumber, siteName: job.siteName })),
        policyState,
        timeZone,
        weekDayKey,
      }),
    [rows, policyState, timeZone, weekDayKey]
  )

  const weekLabel = `${format(weekStart, 'd MMM')} – ${format(organizationCalendarWeekEnd(weekStart), 'd MMM yyyy')}`

  const finish = (text: string) => {
    setMessage([text, leftOutMessage].filter(Boolean).join(' '))
    setOpen(false)
  }

  const downloadWeek = (destination: ScheduleCalendarDestination) => {
    if (events.length > 0) {
      downloadIcsFile(
        scheduleCalendarIcs({
          events,
          calendarName: scheduleCalendarName(organizationName),
          stampIso: new Date().toISOString(),
        }),
        scheduleCalendarFileName(weekDayKey)
      )
    }
    finish(scheduleCalendarFileMessage({ destination, count: events.length }))
  }

  // Google and Outlook take one event per link; a week of several is the file, so each booking stays its own event.
  const openSite = (destination: 'google' | 'outlook') => {
    const event = events.length === 1 ? scheduleCalendarPackedEvent({ events }) : null
    if (!event) return downloadWeek(destination)
    window.open(
      destination === 'google' ? googleCalendarEventUrl(event) : outlookWebEventUrl(event),
      '_blank',
      'noopener,noreferrer'
    )
    finish(scheduleCalendarResultMessage({ destination, opened: true }))
  }

  const copy = SCHEDULE_CALENDAR_COPY

  return (
    <div className="space-y-2">
      <div className="relative" ref={menuRef}>
        <div className="flex overflow-hidden rounded-xl border border-blue-200 bg-blue-600 shadow-xs">
          <button
            type="button"
            onClick={() => downloadWeek('apple')}
            className="inline-flex flex-1 items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            {copy.button}
            {events.length > 0 && (
              <span className="rounded-full bg-blue-500 px-2 py-0.5 text-[11px] font-bold text-white">
                {events.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="border-l border-blue-500 px-3 text-white transition hover:bg-blue-700"
            aria-expanded={open}
            aria-label="Choose calendar app"
          >
            ▾
          </button>
        </div>

        {open && (
          <div className="absolute left-0 right-0 z-20 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-sm font-semibold text-slate-900">{copy.pickerTitle}</p>
              <p className="mt-0.5 text-xs text-slate-500">{copy.pickerSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => downloadWeek('apple')}
              className="flex w-full flex-col items-start px-4 py-3 text-left text-sm transition hover:bg-slate-50"
            >
              <span className="font-semibold text-slate-900">{copy.file.title}</span>
              <span className="mt-0.5 text-xs text-slate-500">{copy.file.subtitle}</span>
            </button>
            <button
              type="button"
              onClick={() => openSite('google')}
              className="flex w-full flex-col items-start px-4 py-3 text-left text-sm transition hover:bg-slate-50"
            >
              <span className="font-semibold text-slate-900">{copy.destinations.google.title}</span>
              <span className="mt-0.5 text-xs text-slate-500">
                {events.length <= 1 ? copy.web.googleOne : copy.web.googleWeek}
              </span>
            </button>
            <button
              type="button"
              onClick={() => openSite('outlook')}
              className="flex w-full flex-col items-start px-4 py-3 text-left text-sm transition hover:bg-slate-50"
            >
              <span className="font-semibold text-slate-900">{copy.destinations.outlook.title}</span>
              <span className="mt-0.5 text-xs text-slate-500">
                {events.length <= 1 ? copy.web.outlookOne : copy.web.outlookWeek}
              </span>
            </button>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Week of {weekLabel}. Works with Apple Calendar, Google Calendar, and Outlook on Mac or Windows.
      </p>

      {message && (
        <div
          role="status"
          className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900"
        >
          {message}
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="ml-2 font-semibold text-green-700 underline"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
