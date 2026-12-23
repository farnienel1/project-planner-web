/**
 * The clash card's time bars: windows, ticks and colours. The measuring and the words (how long the bookings overlap, a
 * booking's title and time) are the rulebook's (`lib/canonical/clashTimeline.ts`), under this file's older names.
 */
import { CLASH_FULL_DAY_WINDOW, clashEntryIsAllDay, type ClashCardEntry, type ClashWindow } from '@/lib/canonical'

export {
  clashDurationText as formatDuration,
  clashEntryInterval as intervalOf,
  clashEntryOverlapMinutes as clashMinutesFor,
  clashEntryTimeText as timeText,
  clashEntryTitle as displayTitle,
  clashOverlapAnalysis as analyse,
  clashPlacesWord as placeWord,
  formatClockMinutes as formatClock,
} from '@/lib/canonical'
export type { ClashAnalysis, ClashRegion, ClashWindow } from '@/lib/canonical'

export type ClashTimelineEntry = ClashCardEntry

export const DAY_MINUTES = 24 * 60
export const FULL_DAY_WINDOW: ClashWindow = CLASH_FULL_DAY_WINDOW
export const FULL_DAY_TICKS = [0, 6 * 60, 12 * 60, 18 * 60, DAY_MINUTES]

export function windowSpan(window: ClashWindow): number {
  return Math.max(1, window.endMinutes - window.startMinutes)
}

export function fitWindow(entries: ClashTimelineEntry[]): ClashWindow {
  const timed = entries.filter((entry) => !clashEntryIsAllDay(entry))
  if (timed.length === 0) return { startMinutes: 6 * 60, endMinutes: 20 * 60 }
  let start = Math.max(0, Math.floor(Math.min(...timed.map((e) => e.startMinutes)) / 60) * 60 - 60)
  let end = Math.min(
    DAY_MINUTES,
    Math.ceil(Math.max(...timed.map((e) => e.endMinutes)) / 60) * 60 + 60
  )
  let guard = 0
  while (end - start < 8 * 60 && guard < 48) {
    guard += 1
    if (start > 0) start = Math.max(0, start - 60)
    else if (end < DAY_MINUTES) end = Math.min(DAY_MINUTES, end + 60)
    else break
  }
  return { startMinutes: start, endMinutes: end }
}

export function axisTicks(window: ClashWindow): number[] {
  const spanHours = windowSpan(window) / 60
  const steps = [1, 2, 3, 4, 6]
  for (const step of steps) {
    if (Math.floor(spanHours / step) + 1 <= 6) {
      const stepMin = step * 60
      const ticks: number[] = []
      let t = Math.ceil(window.startMinutes / stepMin) * stepMin
      while (t <= window.endMinutes) {
        ticks.push(t)
        t += stepMin
      }
      return ticks.length === 0 ? [window.startMinutes, window.endMinutes] : ticks
    }
  }
  return [window.startMinutes, window.endMinutes]
}

export function fractionInWindow(window: ClashWindow, minutes: number): number {
  return (minutes - window.startMinutes) / windowSpan(window)
}

export const CLASH_BAR_PALETTES = [
  {
    ink: '#177248',
    soft: '#DFF1E8',
    bar: 'linear-gradient(#2AA06B, #177248)',
  },
  {
    ink: '#0A5FC0',
    soft: '#E2EEFB',
    bar: 'linear-gradient(#2E85E8, #0A5FC0)',
  },
  {
    ink: '#4A3FC0',
    soft: '#E7E5FB',
    bar: 'linear-gradient(#7C6FE8, #4A3FC0)',
  },
  {
    ink: '#9A5B08',
    soft: '#FBEFD8',
    bar: 'linear-gradient(#D08A1C, #9A5B08)',
  },
] as const
