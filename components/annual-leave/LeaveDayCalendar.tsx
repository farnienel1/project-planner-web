'use client'

import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
} from 'date-fns'
import {
  isOrganizationWeekendCalendarDate,
  organizationCalendarWeekEnd,
  organizationCalendarWeekStart,
  organizationTodayCalendarDate,
} from '@/lib/orgTime/organizationWeek'
import type { AnnualLeaveDayKind } from '@/lib/annualLeave/dayStatus'
import { leaveDayClass, TEAM_MANY_AWAY_FILL } from './leaveDayClass'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function AnnualLeaveLegend({ showTwoOrMoreAway = false }: { showTwoOrMoreAway?: boolean } = {}) {
  const items: ReadonlyArray<readonly [string, string]> = [
    ['bg-emerald-500', 'Approved'],
    ['bg-emerald-300', 'Half day'],
    ['bg-amber-400', 'Pending'],
    ['bg-violet-400', 'Bank holiday'],
    ['bg-slate-200', 'Weekend'],
    ...(showTwoOrMoreAway ? ([[TEAM_MANY_AWAY_FILL, 'Two or more on leave']] as const) : []),
  ]
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-(--ink3)">
      {items.map(([swatch, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-xs ${swatch}`} />
          {label}
        </span>
      ))}
    </div>
  )
}

function spokenLabel(day: Date, kind: AnnualLeaveDayKind, holiday: string | null, selected: boolean): string {
  const when = format(day, 'd MMMM')
  if (holiday) return `${when}, ${holiday}, bank holiday, not bookable`
  if (selected) return `${when}, selected`
  if (kind === 'approvedFull') return `${when}, approved full day`
  if (kind === 'approvedHalf') return `${when}, approved half day`
  if (kind === 'pendingFull' || kind === 'pendingHalf') return `${when}, pending`
  return when
}

export function LeaveDayCalendar({
  month,
  onMonthChange,
  getDayKind,
  selectedDay,
  selectedDays,
  onDayClick,
  disableLocked = false,
  bankHolidayName,
  onBankHoliday,
  dayCaption,
  teamAway,
  teamSelectedDay,
}: {
  month: Date
  onMonthChange: (d: Date) => void
  getDayKind: (day: Date) => AnnualLeaveDayKind
  selectedDay?: Date | null
  selectedDays?: Date[]
  onDayClick: (day: Date) => void
  disableLocked?: boolean
  bankHolidayName?: (day: Date) => string | null
  onBankHoliday?: (name: string, day: Date) => void
  dayCaption?: (day: Date) => string | null
  /** Team "Who is off" calendar: the people on leave that day (approved and pending, `teamLeaveOnDay`). */
  teamAway?: (day: Date) => ReadonlyArray<{ name: string; pending: boolean }>
  /** Team calendar: the day whose summary is shown (outlined). */
  teamSelectedDay?: Date | null
}) {
  // Rulebook §1 (1.36.0, FU-4): the Monday–Sunday organisation week and the organisation's today, not the browser's.
  const start = organizationCalendarWeekStart(startOfMonth(month))
  const end = organizationCalendarWeekEnd(endOfMonth(month))
  const days = eachDayOfInterval({ start, end })
  const today = organizationTodayCalendarDate()

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onMonthChange(addMonths(month, -1))}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          aria-label="Previous month"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <p className="text-base font-bold text-slate-900">{format(month, 'MMMM yyyy')}</p>
        <button
          type="button"
          onClick={() => onMonthChange(addMonths(month, 1))}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          aria-label="Next month"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7">
        {WEEKDAYS.map((d) => (
          <div
            key={d}
            className="py-1 text-center text-[11px] font-bold uppercase tracking-wide text-slate-400"
          >
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const inMonth = isSameMonth(day, month)
          const kind = getDayKind(day)
          const isSelected = selectedDay ? isSameDay(day, selectedDay) : false
          const isMultiSelected = selectedDays?.some((d) => isSameDay(d, day)) ?? false
          const todayDay = isSameDay(day, today)
          const weekend = isOrganizationWeekendCalendarDate(day)
          const holiday = inMonth ? bankHolidayName?.(day) || null : null
          const locked = disableLocked && (kind === 'approvedFull' || kind === 'pendingFull')
          const caption = inMonth ? dayCaption?.(day) : null
          const awayNames = inMonth && teamAway ? teamAway(day) : []
          const btnClass = leaveDayClass({
            kind,
            inMonth,
            selected: isSelected || isMultiSelected,
            todayDay,
            weekend,
            bankHoliday: Boolean(holiday),
            teamCount: teamAway ? awayNames.length : undefined,
            teamPending: awayNames.some((entry) => entry.pending),
            teamSelected: Boolean(inMonth && teamSelectedDay && isSameDay(day, teamSelectedDay)),
          })
          const label = !inMonth
            ? undefined
            : awayNames.length > 0
              ? `${format(day, 'd MMMM')}, ${awayNames.map((entry) => (entry.pending ? `${entry.name} (pending)` : entry.name)).join(', ')} on leave${holiday ? `, ${holiday}, bank holiday` : ''}`
              : spokenLabel(day, kind, holiday, isSelected || isMultiSelected)

          return (
            <button
              key={day.toISOString()}
              type="button"
              disabled={!inMonth || locked}
              aria-label={label}
              onClick={() => {
                if (!inMonth) return
                if (holiday) {
                  onBankHoliday?.(holiday, day)
                  return
                }
                onDayClick(day)
              }}
              className={btnClass}
            >
              <span>{format(day, 'd')}</span>
              {holiday ? <span className="mt-0.5 h-1 w-1 rounded-full bg-violet-600" /> : null}
              {caption ? <span className="text-[9px] font-bold leading-none">{caption}</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
