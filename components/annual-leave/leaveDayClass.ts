import { leaveCalendarDayColour, type LeaveCalendarColour, type LeaveDayKind } from '@/lib/canonical'

/** Two or more people on leave: solid blue with white text (owner request 25 Nov; 5.2:1 in both themes; the same blue on iOS). */
export const TEAM_MANY_AWAY_FILL = 'bg-blue-600'
/** Weekends: the neutral muted grey (themed in dark mode). */
const WEEKEND_FILL = 'bg-slate-100 text-slate-600'

const PENDING_FILL = 'bg-amber-100 font-semibold text-amber-950 ring-2 ring-amber-400 ring-inset'

/**
 * The web colours for each calendar day key (rulebook 1.144.0 §9 `leaveCalendarDayColour`). Fixed colours, AA in both
 * themes: one person away green (amber when it is a request), two or more blue (an amber inner ring when any is one).
 */
const COLOUR_CLASS: Record<LeaveCalendarColour, string> = {
  outside: 'cursor-default text-slate-300',
  selected: 'bg-blue-600 font-bold text-white shadow-xs',
  teamOne: 'bg-emerald-500 font-semibold text-emerald-950',
  teamOnePending: PENDING_FILL,
  teamMany: `${TEAM_MANY_AWAY_FILL} font-semibold text-white`,
  teamManyPending: `${TEAM_MANY_AWAY_FILL} font-semibold text-white ring-2 ring-amber-400 ring-inset`,
  bankHoliday: 'bg-violet-100 font-semibold text-violet-800',
  approvedFull: 'bg-emerald-500 font-semibold text-white',
  approvedHalf: 'bg-[linear-gradient(135deg,#10b981_50%,#a7f3d0_50%)] font-semibold text-slate-900',
  pending: PENDING_FILL,
  weekend: WEEKEND_FILL,
  none: 'cursor-pointer text-slate-700 hover:bg-slate-100',
}

/** A calendar day's classes. */
export function leaveDayClass(input: {
  kind: LeaveDayKind
  inMonth: boolean
  selected: boolean
  todayDay: boolean
  weekend: boolean
  bankHoliday: boolean
  /** Team calendar: how many people are on leave. Left out on a person's own calendar. */
  teamCount?: number
  /** Team calendar: someone's leave that day is a pending request. */
  teamPending?: boolean
  /** Team calendar: the day whose summary is shown below the calendar. */
  teamSelected?: boolean
}): string {
  const colour = leaveCalendarDayColour(input)
  let cls = 'relative flex h-12 w-full flex-col items-center justify-center rounded-lg text-base font-medium transition-all '
  if (colour !== 'outside') {
    if (input.todayDay) cls += 'ring-2 ring-slate-900 ring-offset-1 '
    if (input.teamSelected) cls += 'outline outline-2 outline-offset-2 outline-blue-600 '
  }
  return cls + COLOUR_CLASS[colour]
}
