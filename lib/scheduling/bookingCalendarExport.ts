/**
 * Web plumbing for My Schedule's "Add this week to Calendar": the stored rows as the rulebook takes them, the file
 * download and the Google / Outlook compose links. Which bookings, their hours, days, titles and the file text are the
 * rulebook's (`scheduleCalendarEvents`, `scheduleCalendarIcs`, `scheduleCalendarPackedEvent`).
 */
import type { ScheduleCalendarLabourBooking, ScheduleCalendarManagerBooking, ScheduleCalendarPackedEvent } from '@/lib/canonical'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking } from '@/types'

const instantMs = (date: Date | string): number => new Date(date).getTime()

/** Labour rows for `scheduleCalendarEvents`. The notes stay behind: a calendar event never carries them. */
export function calendarLabourRows(bookings: readonly Booking[]): ScheduleCalendarLabourBooking[] {
  return bookings.map((booking) => ({
    id: booking.id,
    dateMs: instantMs(booking.date),
    timeSlot: String(booking.timeSlot ?? ''),
    workStartTime: booking.workStartTime ?? null,
    workEndTime: booking.workEndTime ?? null,
    isBreakRemoved: booking.isBreakRemoved === true,
    status: booking.status == null ? null : String(booking.status),
    projectId: booking.projectId,
  }))
}

/** Manager schedule bookings store no status (`parseManagerSiteBookingDocument`), so none is passed. */
export function calendarManagerRows(bookings: readonly ManagerSiteBooking[]): ScheduleCalendarManagerBooking[] {
  return bookings.map((booking) => ({
    id: booking.id,
    dateMs: instantMs(booking.date),
    timeSlot: booking.timeSlot,
    workStartTime: booking.workStartTime ?? null,
    workEndTime: booking.workEndTime ?? null,
    isBreakRemoved: booking.isBreakRemoved === true,
    locationType: booking.locationType,
    locationId: booking.locationId ?? null,
    customLocationName: booking.customLocationName ?? null,
  }))
}

export function downloadIcsFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/** The event's own instants, shown in the organisation's zone (`ctz`). */
export function googleCalendarEventUrl(event: ScheduleCalendarPackedEvent): string {
  const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${stamp(event.startIso)}/${stamp(event.endIso)}`,
    ctz: event.timeZone,
  })
  if (event.details) params.set('details', event.details)
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export function outlookWebEventUrl(event: ScheduleCalendarPackedEvent): string {
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: event.title,
    startdt: event.startIso,
    enddt: event.endIso,
  })
  if (event.details) params.set('body', event.details)
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`
}
