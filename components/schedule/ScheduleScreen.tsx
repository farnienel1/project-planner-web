'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  format,
  addWeeks,
  subWeeks,
  addDays,
  isSameDay,
  differenceInCalendarDays,
  getISOWeek,
} from 'date-fns'
import {
  calendarDateOfKey,
  calendarDayKey,
  organizationCalendarWeekEnd,
  organizationCalendarWeekStart,
  organizationCurrentWeekStart,
  organizationMidnightOfCalendarDate,
  organizationTodayCalendarDate,
} from '@/lib/orgTime/organizationWeek'
import { isRoleOnlyPersonName, samePersonIds } from '@/lib/staff/userRosterUtils'
import type { Booking } from '@/types'
import { BookingEditSheet } from '@/components/schedule/BookingEditSheet'
import { useLeaveConflictCheck } from '@/components/scheduling/useLeaveConflictCheck'
import { AddWeekToCalendarButton, type MyScheduleCalendarRows } from '@/components/schedule/AddWeekToCalendarButton'
import {
  MyScheduleTotalHoursCard,
  myScheduleAnnualLeaveLabel,
  myScheduleClockSubtitle,
  myScheduleStripeClass,
} from '@/components/schedule/MyScheduleLooks'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { myScheduleLeaveRecords } from '@/lib/schedule/myScheduleLeave'
import { myScheduleWeekHeading } from '@/lib/schedule/weekHeading'
import { policyForBookingDate } from '@/lib/scheduling/bookingSlotRules'
import { bookingTimesText } from '@/lib/scheduling/bookingRowHours'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { bookingJobLabel } from '@/lib/canonical'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingHistoryFrom } from '@/lib/stores/useBookingHistory'
import { normalizeDocumentId, type MyScheduleClashMarker } from '@/lib/canonical'
import { MyScheduleClashMarkerButton } from '@/components/schedule/MyScheduleClashMarker'

/** A role word is not a person. Prefer the looked-up name, then the signed-in name. */
function personLabel(primary?: string, fallback?: string): string {
  for (const value of [primary, fallback]) {
    const name = (value || '').trim()
    if (name && !isRoleOnlyPersonName(name)) return name
  }
  return ''
}

/** The organisation day of a stored booking. A week cell or picked day is a calendar date: `calendarDayKey`. */
function scheduleDayKey(value: Date): string {
  return dayKey(value)
}

/** A stored booking's organisation day as a calendar date, like the week's cells. */
function bookingCalendarDate(booking: Pick<Booking, 'date'>): Date {
  return calendarDateOfKey(scheduleDayKey(new Date(booking.date)))
}

/** Days from the company's today to a calendar date: 0 today, below 0 past. Never the computer's today. */
function daysFromToday(date: Date): number {
  return differenceInCalendarDays(date, organizationTodayCalendarDate())
}

type FilterStatus = 'all' | 'confirmed' | 'tentative'

function humanDate(d: Date): string {
  const diff = daysFromToday(d)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  if (diff > 0 && diff < 7) return format(d, 'EEEE')
  return format(d, 'EEEE, d MMMM yyyy')
}

function slotLabel(slot: string): string {
  const s = (slot || '').toUpperCase()
  if (s === 'FULL DAY' || s === 'FULLDAY') return 'Full day'
  if (s === 'AM' || s === 'MORNING') return 'Morning (AM)'
  if (s === 'PM' || s === 'AFTERNOON') return 'Afternoon (PM)'
  if (s === 'CUSTOM_HOURS') return 'Custom hours'
  return slot || 'Unspecified'
}

function bookingStatus(value: string): string {
  return (value || '').toLowerCase()
}

function DayPill({
  date,
  count,
  selected,
  onClick,
}: {
  date: Date
  count: number
  selected: boolean
  onClick: () => void
}) {
  const today = daysFromToday(date) === 0
  return (
    <button
      type="button"
      onClick={onClick}
      className={`day ${today ? 'today' : ''} ${selected ? 'sel' : ''}`}
      style={{ minHeight: 0, padding: '10px 8px', alignItems: 'center' }}
    >
      <span className="muted xs" style={{ fontWeight: 700, textTransform: 'uppercase' }}>
        {format(date, 'EEE')}
      </span>
      <b style={{ fontFamily: 'var(--head)', fontSize: 18 }}>{format(date, 'd')}</b>
      {count > 0 ? <span className="count">{count}</span> : <span className="h-4" />}
    </button>
  )
}

function SlotPill({ slot, booking }: { slot: string; booking?: Pick<Booking, 'timeSlot' | 'workStartTime' | 'workEndTime'> }) {
  const s = (slot || '').toUpperCase()
  let color = 'bg-slate-100 text-slate-600'
  if (s.includes('FULL')) color = 'bg-indigo-50 text-indigo-700'
  else if (s === 'AM' || s === 'MORNING') color = 'bg-amber-50 text-amber-700'
  else if (s === 'PM' || s === 'AFTERNOON') color = 'bg-violet-50 text-violet-700'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${color}`}>
      {booking ? bookingTimesText(booking) : slotLabel(slot)}
    </span>
  )
}

/**
 * Rulebook 1.16.0 §5 (`bookingLeaveConflicts`): editing a booking from the schedule asks about the person's annual
 * leave when the slot or times change, like every other booking flow (purple rows, tick or ✕).
 */
function LeaveCheckedBookingEditSheet(props: Parameters<typeof BookingEditSheet>[0]) {
  const leaveCheck = useLeaveConflictCheck()
  const personId = String(props.booking.operativeId || '')
  const conflictsFor = personId
    ? leaveCheck.checkFor(
        // Guardrail 1 (rulebook 1.101.0): every id the booked person goes by, never the one stored id.
        leaveCheck.personForBooking(personId, props.operativeName || 'This person'),
        new Date(props.booking.date),
        [props.booking.id]
      )
    : undefined
  return <BookingEditSheet {...props} conflictsFor={conflictsFor} />
}

function BookingCard({
  clashMarker,
  booking,
  operativeName,
  projectName,
  isHighlighted,
  canEdit,
  onSave,
  onDelete,
}: {
  clashMarker?: MyScheduleClashMarker | null
  booking: Booking
  operativeName: string
  projectName: string
  isHighlighted: boolean
  canEdit?: boolean
  onSave?: (updates: Partial<Booking>) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [expanded, setExpanded] = useState(isHighlighted)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const past = daysFromToday(bookingCalendarDate(booking)) < 0

  // Becoming highlighted opens the card (render-time, not an effect).
  const [prevHighlighted, setPrevHighlighted] = useState(isHighlighted)
  if (prevHighlighted !== isHighlighted) {
    setPrevHighlighted(isHighlighted)
    if (isHighlighted) setExpanded(true)
  }

  useEffect(() => {
    if (isHighlighted && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [isHighlighted])

  return (
    <>
    <div
      ref={cardRef}
      id={`booking-${booking.id}`}
      className={`overflow-hidden card ${
        isHighlighted ? 'shadow-[0_0_0_2px_var(--blue),var(--sh)]' : past ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-stretch">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-stretch gap-0 text-left"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <div
          className={`w-1 shrink-0 self-stretch ${
            booking.source === 'manager' ? myScheduleStripeClass('office') : myScheduleStripeClass('project')
          }`}
        />

        <div className="min-w-0 flex-1 px-4 py-3">
          <p className={`truncate text-[15px] font-semibold ${past ? 'text-(--ink3)' : ''}`}>
            {projectName}
          </p>
          <p className="mt-0.5 text-[12px] font-medium text-(--ink3)">
            {myScheduleClockSubtitle(booking)}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
              {operativeName}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <SlotPill slot={String(booking.timeSlot)} booking={booking} />
          </div>
        </div>

        <svg
          className={`mt-1.5 h-4 w-4 shrink-0 text-slate-300 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {/* Rulebook 1.39.0 §10: the clash marker sits beside the row's button, never inside it. */}
      {clashMarker ? (
        <div className="flex shrink-0 items-start pr-3 pt-3">
          <MyScheduleClashMarkerButton marker={clashMarker} />
        </div>
      ) : null}
      </div>

      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Operative</p>
              <p className="mt-0.5 font-medium text-slate-800">{operativeName}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Project</p>
              <p className="mt-0.5 font-medium text-slate-800">{projectName}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Date</p>
              <p className="mt-0.5 font-medium text-slate-800">{format(bookingCalendarDate(booking), 'EEEE d MMMM yyyy')}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Time slot</p>
              <p className="mt-0.5 font-medium text-slate-800">{bookingTimesText(booking)}</p>
            </div>
            {booking.bookedBy && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Booked by</p>
                <p className="mt-0.5 font-medium text-slate-800">{booking.bookedBy}</p>
              </div>
            )}
          </div>
          {booking.notes && (
            <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600">{booking.notes}</p>
          )}
          {canEdit && onSave && (
            <div className="mt-3 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {onDelete ? 'Edit or delete booking' : 'Edit booking'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
    {/* Rulebook §2 (1.33.0): the sheet deletes only when `bookingRemoveAction` is `delete`; there is no cancel. */}
    {editing && onSave && (
      <LeaveCheckedBookingEditSheet
        booking={booking}
        operativeName={operativeName}
        projectName={projectName}
        saving={saving}
        onClose={() => setEditing(false)}
        onSave={async (updates) => {
          setSaving(true)
          try {
            await onSave(updates)
          } finally {
            setSaving(false)
          }
        }}
        onDelete={
          onDelete
            ? async () => {
                setSaving(true)
                try {
                  await onDelete()
                } finally {
                  setSaving(false)
                }
              }
            : undefined
        }
      />
    )}
    </>
  )
}

function DaySection({
  date,
  bookings,
  operativesById,
  peopleById,
  projectsById,
  selectedDate,
  highlightBookingId,
  canEditBookings,
  onSaveBooking,
  onDeleteBooking,
  selfDisplayName,
  canWriteBookingFor,
  canDeleteBookingFor,
  clashMarkers,
}: {
  date: Date
  bookings: Booking[]
  operativesById: Map<string, string>
  peopleById?: Map<string, string>
  projectsById: Map<string, string>
  selectedDate: Date | null
  highlightBookingId: string | null
  canEditBookings?: boolean
  onSaveBooking?: (bookingId: string, updates: Partial<Booking>) => Promise<void>
  onDeleteBooking?: (bookingId: string) => Promise<void>
  selfDisplayName?: string
  /** Rulebook 1.10.0 `canWriteBooking` / `canDeleteBooking` per booking; missing → allowed by the flags above. */
  canWriteBookingFor?: (booking: Booking) => boolean
  canDeleteBookingFor?: (booking: Booking) => boolean
  clashMarkers?: ReadonlyMap<string, MyScheduleClashMarker>
}) {
  const today = daysFromToday(date) === 0
  const past = daysFromToday(date) < 0
  const isSelected = selectedDate ? isSameDay(date, selectedDate) : false
  const sectionRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isSelected && sectionRef.current && !highlightBookingId) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [isSelected, highlightBookingId])

  const confirmed = bookings.filter((b) => bookingStatus(String(b.status)) === 'confirmed').length
  const tentative = bookings.filter((b) => bookingStatus(String(b.status)) === 'tentative').length

  return (
    <div
      ref={sectionRef}
      className={`scroll-mt-4 ${isSelected ? 'rounded-2xl ring-2 ring-blue-200 ring-offset-2' : ''}`}
    >
      <div className={`mb-3 flex items-center gap-3 px-1 ${past ? 'opacity-50' : ''}`}>
        <div
          className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-center ${
            today ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <span className={`text-[9px] font-bold uppercase tracking-wider ${today ? 'text-blue-200' : 'text-slate-400'}`}>
            {format(date, 'EEE')}
          </span>
          <span className={`text-base font-bold leading-none ${today ? 'text-white' : 'text-slate-800'}`}>
            {format(date, 'd')}
          </span>
        </div>
        <div>
          <p className={`text-sm font-semibold ${today ? 'text-blue-700' : 'text-slate-800'}`}>
            {humanDate(date)}
            {today && (
              <span className="ml-2 inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                TODAY
              </span>
            )}
          </p>
          <p className="text-xs text-slate-400">
            {format(date, 'MMMM yyyy')} · {bookings.length} booking{bookings.length !== 1 ? 's' : ''}
            {confirmed > 0 && ` · ${confirmed} confirmed`}
            {tentative > 0 && ` · ${tentative} tentative`}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {bookings.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-400">
            No bookings scheduled
          </p>
        ) : (
          bookings.map((b) => (
            <BookingCard
              key={b.id}
              booking={b}
              clashMarker={clashMarkers?.get(b.id) ?? null}
              operativeName={
                b.source === 'manager' && b.bookedBy
                  ? personLabel(peopleById?.get(b.bookedBy), selfDisplayName)
                  : b.operativeId
                    ? personLabel(operativesById.get(b.operativeId), selfDisplayName)
                    : personLabel(selfDisplayName) || 'You'
              }
              projectName={
                b.displayTitle || bookingJobLabel(projectsById.get(b.projectId))
              }
              isHighlighted={highlightBookingId === b.id}
              canEdit={canEditBookings && b.source !== 'manager' && (canWriteBookingFor ? canWriteBookingFor(b) : true)}
              onSave={onSaveBooking ? (updates) => onSaveBooking(b.id, updates) : undefined}
              onDelete={
                onDeleteBooking && (canDeleteBookingFor ? canDeleteBookingFor(b) : true)
                  ? () => onDeleteBooking(b.id)
                  : undefined
              }
            />
          ))
        )}
      </div>
    </div>
  )
}

function MiniStat({
  label,
  value,
  sub,
  color,
}: {
  label: string
  value: number | string
  sub?: string
  color: string
}) {
  return (
    <div className="card pad">
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
      <p className="mt-0.5 text-xs font-medium text-slate-500">{label}</p>
      {sub && <p className="mt-0.5 text-[10px] text-slate-400">{sub}</p>}
    </div>
  )
}

export function ScheduleScreen({
  variant = 'overview',
  organizationName,
  organizationId,
  bookings,
  operativesById,
  peopleById,
  projectsById,
  loading,
  focusDate,
  focusOperativeId,
  focusOperativeName,
  highlightBookingId,
  canEditBookings = false,
  onSaveBooking,
  onDeleteBooking,
  payrollPolicy,
  canWriteBookingFor,
  canDeleteBookingFor,
  clashMarkers,
  calendarRows,
}: {
  variant?: 'overview' | 'personal'
  organizationName: string
  organizationId?: string
  bookings: Booking[]
  operativesById: Map<string, string>
  peopleById?: Map<string, string>
  projectsById: Map<string, string>
  loading?: boolean
  focusDate?: Date | null
  focusOperativeId?: string | null
  focusOperativeName?: string | null
  highlightBookingId?: string | null
  canEditBookings?: boolean
  onSaveBooking?: (bookingId: string, updates: Partial<Booking>) => Promise<void>
  onDeleteBooking?: (bookingId: string) => Promise<void>
  payrollPolicy?: OrgPayrollTimePolicy
  /** Rulebook 1.10.0 `canWriteBooking` / `canDeleteBooking` per booking; missing → allowed by the flags above. */
  canWriteBookingFor?: (booking: Booking) => boolean
  canDeleteBookingFor?: (booking: Booking) => boolean
  /** Rulebook 1.39.0 §10: My Schedule only — the clash marker per booking id. */
  clashMarkers?: ReadonlyMap<string, MyScheduleClashMarker>
  /** The person's own bookings as stored, for "Add this week to Calendar" (rulebook §10, `scheduleCalendarEvents`). */
  calendarRows?: MyScheduleCalendarRows
}) {
  const isPersonal = variant === 'personal'
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all')
  const [search, setSearch] = useState('')
  const [weekStart, setWeekStart] = useState(() =>
    // Rulebook §1 (1.36.0, FU-4): the organisation's week (and its current week when no day is focused).
    focusDate ? organizationCalendarWeekStart(focusDate) : organizationCurrentWeekStart()
  )
  const [selectedDate, setSelectedDate] = useState<Date | null>(focusDate ?? organizationTodayCalendarDate())
  const [showPast, setShowPast] = useState(() =>
    focusDate ? daysFromToday(focusDate) < 0 : false
  )

  // A new focus day moves the selection and week to it (render-time, not an effect; the initial state above already
  // covers the first one).
  const [prevFocusDate, setPrevFocusDate] = useState(focusDate)
  if (prevFocusDate !== focusDate) {
    setPrevFocusDate(focusDate)
    if (focusDate) {
      setSelectedDate(focusDate)
      setWeekStart(organizationCalendarWeekStart(focusDate))
      if (daysFromToday(focusDate) < 0) setShowPast(true)
    }
  }

  // An earlier week, or "Show past", reaches before the launch booking download.
  const openOrganizationId = useAuthStore((state) => state.organization?.id || '')
  useBookingHistoryFrom(organizationId || openOrganizationId, weekStart, { fullHistory: showPast })

  // My Schedule shows the signed-in person's annual leave (iOS `annualLeaveDisplayLabel`).
  const authUser = useAuthStore((state) => state.user)
  const holidayOrgId = organizationId || openOrganizationId
  const { bookings: holidayBookings, loadBookings: loadHolidayBookings, loadedOrgId: holidaysLoadedOrgId } = useHolidayStore()
  const rosterOperatives = useOperativeStore((state) => state.operatives)
  const { users, userIdAliases } = useOrgUserStore()
  // Rulebook §10 / 1.9.0: leave is live here. `loadBookings` attaches (or re-attaches to) the holidayBookings
  // listener, so a request or decision on any platform appears without reopening the screen.
  useEffect(() => {
    if (isPersonal && holidayOrgId) void loadHolidayBookings(holidayOrgId)
  }, [isPersonal, holidayOrgId, loadHolidayBookings])
  const myHolidays = useMemo(
    () =>
      isPersonal && authUser && holidaysLoadedOrgId === holidayOrgId
        ? myScheduleLeaveRecords(authUser, holidayBookings, rosterOperatives, [
            ...samePersonIds(authUser.id, users, userIdAliases),
          ])
        : [],
    [isPersonal, authUser, holidaysLoadedOrgId, holidayOrgId, holidayBookings, rosterOperatives, users, userIdAliases]
  )

  const scopedBookings = useMemo(() => {
    if (variant === 'personal') return bookings
    if (!focusOperativeId) return bookings
    return bookings.filter((b) => normalizeDocumentId(b.operativeId) === normalizeDocumentId(focusOperativeId))
  }, [bookings, focusOperativeId, variant])

  const filteredBookings = useMemo(() => {
    let list = [...scopedBookings]
    if (filterStatus !== 'all') {
      list = list.filter((b) => bookingStatus(String(b.status)) === filterStatus)
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter((b) => {
        const opName = (operativesById.get(b.operativeId) || '').toLowerCase()
        const projName = (projectsById.get(b.projectId) || '').toLowerCase()
        return opName.includes(q) || projName.includes(q) || b.notes?.toLowerCase().includes(q)
      })
    }
    return list
  }, [scopedBookings, filterStatus, search, operativesById, projectsById])

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, Booking[]>()
    filteredBookings.forEach((b) => {
      const d = b.date instanceof Date ? b.date : new Date(b.date)
      const key = scheduleDayKey(d)
      const list = map.get(key) || []
      list.push({ ...b, date: d })
      map.set(key, list)
    })
    const slotOrder = ['FULL DAY', 'FULLDAY', 'AM', 'MORNING', 'PM', 'AFTERNOON', 'CUSTOM_HOURS']
    map.forEach((list) => {
      list.sort((a, b) => {
        const ai = slotOrder.indexOf(String(a.timeSlot || '').toUpperCase())
        const bi = slotOrder.indexOf(String(b.timeSlot || '').toUpperCase())
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)
      })
    })
    return map
  }, [filteredBookings])

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  const overviewDates = useMemo(() => {
    const today = organizationTodayCalendarDate()
    return Array.from(bookingsByDate.keys())
      .map((k) => calendarDateOfKey(k))
      .filter((d) => showPast || d >= today)
      .sort((a, b) => a.getTime() - b.getTime())
  }, [bookingsByDate, showPast])

  const datesToRender = isPersonal ? weekDays : overviewDates

  const confirmedCount = scopedBookings.filter((b) => bookingStatus(String(b.status)) === 'confirmed').length
  const tentativeCount = scopedBookings.filter((b) => bookingStatus(String(b.status)) === 'tentative').length
  // Counted from the days above, which are the company's (`scheduleDayKey`), against the company's today.
  const todayKey = calendarDayKey(organizationTodayCalendarDate())
  const countOn = (key: string) => bookingsByDate.get(key)?.length ?? 0
  const todayCount = countOn(todayKey)
  const thisWeekCount = weekDays.reduce((sum, day) => sum + countOn(calendarDayKey(day)), 0)
  const pastCount = [...bookingsByDate.keys()].reduce((sum, key) => (key < todayKey ? sum + countOn(key) : sum), 0)

  if (loading && scopedBookings.length === 0) {
    return (
      <div className="stack" data-hue={variant === 'personal' ? 'sched' : 'daily'}>
        <div className="phead" data-hue={variant === 'personal' ? 'sched' : 'daily'}>
          <div>
            <h1>{variant === 'personal' ? 'My Schedule' : 'Daily overview'}</h1>
            <div className="sub">{variant === 'personal' ? 'Opening your week…' : 'Opening daily overview…'}</div>
          </div>
        </div>
      </div>
    )
  }

  const pageTitle = variant === 'personal' ? 'My Schedule' : 'Daily overview'
  const pageSubtitle =
    variant === 'personal'
      ? focusOperativeName
        ? `Your bookings and assignments for ${organizationName}.`
        : `Your personal schedule for ${organizationName}.`
      : focusOperativeName
        ? `Bookings for ${focusOperativeName} in ${organizationName}.`
        : `All operative bookings across ${organizationName}.`

  return (
    <div className="stack" data-hue={isPersonal ? 'sched' : 'daily'}>
      <div className="phead" data-hue={isPersonal ? 'sched' : 'daily'}>
        <div className="badge-ico">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
          </svg>
        </div>
        <div>
          <h1>{pageTitle}</h1>
          <div className="sub">{pageSubtitle}</div>
        </div>
        <div className="acts">
          {variant === 'overview' ? (
            <Link href="/dashboard/warnings" className="btn" data-hue="warn">
              View warnings
            </Link>
          ) : null}
        </div>
      </div>

      {variant === 'overview' && focusOperativeId && focusOperativeName && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <span>
            Viewing <span className="font-semibold">{focusOperativeName}</span>&apos;s bookings
          </span>
          <Link href="/dashboard/daily-overview" className="font-semibold text-blue-700 hover:text-blue-800">
            Show all bookings
          </Link>
        </div>
      )}

      {!isPersonal && (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="Total bookings" value={scopedBookings.length} color="text-slate-900" />
        <MiniStat
          label="Confirmed"
          value={confirmedCount}
          color="text-green-600"
          sub={`${Math.round((confirmedCount / Math.max(scopedBookings.length, 1)) * 100)}% of total`}
        />
        <MiniStat label="Tentative" value={tentativeCount} color="text-amber-600" />
        <MiniStat
          label="Today"
          value={todayCount}
          color={todayCount > 0 ? 'text-blue-600' : 'text-slate-400'}
          sub={`${thisWeekCount} this week`}
        />
      </div>
      )}

      <div className="card pad">
        <div className="mb-2 flex items-center justify-between px-1">
          <p className="text-xs font-semibold text-slate-700">
            Week {getISOWeek(weekStart)} · {myScheduleWeekHeading(weekStart, organizationCalendarWeekEnd(weekStart))}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setWeekStart((w) => subWeeks(w, 1))
                setSelectedDate((day) => (day ? subWeeks(day, 1) : null))
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 transition hover:bg-slate-50"
              aria-label="Previous week"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekStart(organizationCurrentWeekStart())
                setSelectedDate(organizationTodayCalendarDate())
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekStart((w) => addWeeks(w, 1))
                setSelectedDate((day) => (day ? addWeeks(day, 1) : null))
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 transition hover:bg-slate-50"
              aria-label="Next week"
            >
              ›
            </button>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {weekDays.map((day) => {
            const key = calendarDayKey(day)
            const count = (bookingsByDate.get(key) || []).length
            return (
              <DayPill
                key={day.toISOString()}
                date={day}
                count={count}
                selected={selectedDate ? isSameDay(day, selectedDate) : false}
                onClick={() => {
                  setSelectedDate(day)
                  if (daysFromToday(day) < 0) setShowPast(true)
                }}
              />
            )
          })}
        </div>
      </div>

      {isPersonal && (
        <>
          {calendarRows && (
            <AddWeekToCalendarButton
              rows={calendarRows}
              weekStart={weekStart}
              organizationId={holidayOrgId}
              organizationName={organizationName}
              payrollPolicy={payrollPolicy}
            />
          )}
          {selectedDate && weekDays.some((day) => isSameDay(day, selectedDate)) ? (
            <MyScheduleTotalHoursCard
              bookings={bookingsByDate.get(calendarDayKey(selectedDate)) || []}
              policy={payrollPolicy || DEFAULT_PAYROLL_POLICY}
              date={organizationMidnightOfCalendarDate(selectedDate)}
              annualLeaveLabel={myScheduleAnnualLeaveLabel(
                myHolidays,
                organizationMidnightOfCalendarDate(selectedDate),
                undefined,
                policyForBookingDate(organizationMidnightOfCalendarDate(selectedDate), payrollPolicy ?? null) ?? payrollPolicy
              )}
            />
          ) : null}
        </>
      )}

      {!isPersonal && (
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <input
            type="text"
            placeholder="Search operative, project or notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:outline-hidden"
            aria-label="Search schedule"
          />
        </div>

        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              { value: 'all', label: `All (${scopedBookings.length})` },
              { value: 'confirmed', label: `Confirmed (${confirmedCount})` },
              { value: 'tentative', label: `Tentative (${tentativeCount})` },
            ] as { value: FilterStatus; label: string }[]
          ).map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilterStatus(f.value)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterStatus === f.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowPast((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            showPast
              ? 'border-slate-400 bg-slate-800 text-white'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {showPast ? `Showing past (${pastCount})` : `Show past (${pastCount})`}
        </button>
      </div>
      )}

      {datesToRender.length === 0 ? (
        <div className="empty card pad py-16 text-center">
          <p className="text-sm font-semibold text-slate-700">No bookings found</p>
          <p className="mt-1 text-xs text-slate-400">Try adjusting filters or selecting another week.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {datesToRender.map((date) => {
            const key = calendarDayKey(date)
            const dayBookings = bookingsByDate.get(key) || []
            return (
              <DaySection
                key={key}
                date={date}
                bookings={dayBookings}
                operativesById={operativesById}
                peopleById={peopleById}
                projectsById={projectsById}
                selectedDate={selectedDate}
                highlightBookingId={highlightBookingId ?? null}
                canEditBookings={canEditBookings && Boolean(organizationId)}
                onSaveBooking={onSaveBooking}
                onDeleteBooking={onDeleteBooking}
                canWriteBookingFor={canWriteBookingFor}
                canDeleteBookingFor={canDeleteBookingFor}
                clashMarkers={isPersonal ? clashMarkers : undefined}
                selfDisplayName={variant === 'personal' ? focusOperativeName || undefined : undefined}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
