/**
 * §5 Warnings (Android P64): how a booking clash is measured and worded on its card and in the "Warning dismissed"
 * notice — how long the bookings overlap, how many at once, and each booking's own words. Moved from web
 * `lib/warnings/clashTimeline.ts` unchanged; the iPhone keeps the same maths in `WarningTimelineMath`. Bars, ticks and
 * colours stay in each app. Minutes count from the start of the clash's day; the window is that day, 00:00–24:00.
 */

import { formatClockMinutes } from './engine'

export type ClashCardEntry = {
  bookingId: string
  managerBookingId?: string
  jobNumber?: string
  siteName?: string
  isSmallWorks?: boolean
  locationLabel: string
  timeLabel: string
  startMinutes: number
  endMinutes: number
  hoursLabel: string
}

export type ClashWindow = { startMinutes: number; endMinutes: number }
export const CLASH_FULL_DAY_WINDOW: ClashWindow = { startMinutes: 0, endMinutes: 24 * 60 }
export type ClashRegion = { startMinutes: number; endMinutes: number; concurrency: number }
export type ClashAnalysis = {
  regions: ClashRegion[]
  minutes: number
  peak: number
  startMinutes?: number
  endMinutes?: number
}

/** 23 hours or more, or a booking worded as a full day, reads "All day". */
export function clashEntryIsAllDay(entry: ClashCardEntry): boolean {
  if (Math.max(0, entry.endMinutes - entry.startMinutes) >= 23 * 60) return true
  const time = String(entry.timeLabel ?? '').toLowerCase()
  const hours = String(entry.hoursLabel ?? '').toLowerCase()
  return time.includes('full day') || time === 'all day' || time.includes('full-day') || hours.includes('full day')
}

/** The site name of a booking on a job (its number is shown beside it), else the place. */
export function clashEntryTitle(entry: ClashCardEntry): string {
  if (entry.siteName && entry.jobNumber) return entry.siteName
  return entry.locationLabel
}

/** "All day" or "07:30–16:00". */
export function clashEntryTimeText(entry: ClashCardEntry): string {
  if (clashEntryIsAllDay(entry)) return 'All day'
  return `${formatClockMinutes(entry.startMinutes)}–${formatClockMinutes(entry.endMinutes)}`
}

/** "45m" under an hour, else hours to one decimal: "2.5h", "8h". */
export function clashDurationText(minutes: number): string {
  const hours = Math.max(0, minutes) / 60
  if (hours > 0 && hours < 1) return `${Math.round(hours * 60)}m`
  const rounded = Math.round(hours * 10) / 10
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) return `${Math.round(rounded)}h`
  return `${rounded.toFixed(1)}h`
}

/** "two", "three", then figures: "booked in 4 places". */
export function clashPlacesWord(count: number): string {
  if (count === 2) return 'two'
  if (count === 3) return 'three'
  return String(count)
}

export function clashEntryInterval(
  entry: Pick<ClashCardEntry, 'startMinutes' | 'endMinutes'>,
  window: ClashWindow
): { start: number; end: number } {
  const start = Math.max(window.startMinutes, Math.min(entry.startMinutes, window.endMinutes))
  const end = Math.max(start, Math.min(entry.endMinutes, window.endMinutes))
  return { start, end }
}

/** The stretches where two or more of the bookings run at once, joined where they touch. */
export function clashOverlapAnalysis(
  entries: ReadonlyArray<Pick<ClashCardEntry, 'startMinutes' | 'endMinutes'>>,
  window: ClashWindow = CLASH_FULL_DAY_WINDOW
): ClashAnalysis {
  const intervals = entries.map((entry) => clashEntryInterval(entry, window))
  const points = [...new Set(intervals.flatMap((interval) => [interval.start, interval.end]))].sort((a, b) => a - b)
  const raw: ClashRegion[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i]
    const end = points[i + 1]
    const concurrency = intervals.filter((interval) => interval.start < end && interval.end > start).length
    if (concurrency >= 2) raw.push({ startMinutes: start, endMinutes: end, concurrency })
  }
  const regions: ClashRegion[] = []
  for (const region of raw) {
    const last = regions[regions.length - 1]
    if (last && last.endMinutes === region.startMinutes) {
      last.endMinutes = region.endMinutes
      last.concurrency = Math.max(last.concurrency, region.concurrency)
    } else {
      regions.push({ ...region })
    }
  }
  return {
    regions,
    minutes: regions.reduce((sum, region) => sum + (region.endMinutes - region.startMinutes), 0),
    peak: raw.reduce((max, region) => Math.max(max, region.concurrency), 0),
    ...(regions.length > 0
      ? { startMinutes: regions[0].startMinutes, endMinutes: regions[regions.length - 1].endMinutes }
      : {}),
  }
}

/** How many minutes of one booking run at the same time as another. */
export function clashEntryOverlapMinutes(
  entry: Pick<ClashCardEntry, 'startMinutes' | 'endMinutes'>,
  window: ClashWindow,
  analysis: Pick<ClashAnalysis, 'regions'>
): number {
  const interval = clashEntryInterval(entry, window)
  return analysis.regions.reduce(
    (sum, region) => sum + Math.max(0, Math.min(region.endMinutes, interval.end) - Math.max(region.startMinutes, interval.start)),
    0
  )
}
