/**
 * Contract fixtures for 1.179.0: a job's records stored under its id in capitals, the day of a material line stored
 * without one (P782), and the one sheet listed for each pay run (P781). Plain JSON in; the expected answers are the
 * rulebook's.
 */
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { materialCutOffWarningRows } from './materialCutOffWarnings'
import { parseMaterialLineDocument } from './operationsDocuments'
import { ownTimesheetPerPeriod } from './ownTimesheets'
import { jobIdQueryValues } from './staffAccess'

/** One job, as the website stores it and as an old iPhone wrote it. */
export const JOB = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
export const JOB_IN_CAPITALS = JOB.toUpperCase()

/** Thursday 24 December 2026, 17:00 in London: after the cut-off for the 25th. */
export const CUT_OFF = { now: '2026-12-24T17:00:00.000Z', timeZone: 'Europe/London', projects: [{ id: JOB, jobNumber: 'J-7', siteName: 'Mill Lane' }] }
export const cutOffInput = (bookedAs: string, lineAs: string | null, status = 'ordered') => ({
  ...CUT_OFF,
  bookings: [{ projectId: bookedAs, status: 'Confirmed', dayKey: '2026-12-25' }],
  materials: lineAs ? [{ id: 'M1', projectId: lineAs, status, dayKey: '2026-12-25' }] : [],
})

/** Added at 23:30 UTC on 30 June: 1 July in London, 30 June in New York. */
const added = { material: 'Cable', projectId: JOB, quantity: 2, unit: 'Drum', addedAt: '2026-06-30T23:30:00.000Z' }
export const LINES = {
  'no day stored: the day it was added': added,
  'no day and no addedAt: the day it was created': { ...added, addedAt: undefined, createdAt: '2026-07-04T08:00:00.000Z' },
  'the stored date comes first': { ...added, date: '2026-07-09' },
  'the stored dayKey comes first': { ...added, dayKey: '2026-07-10', date: '2026-07-09' },
  'nothing to read a day from': { ...added, addedAt: undefined },
}

const sheet = (id: string, userId: string, startDayKey: string, endDayKey: string) => ({ id, userId, weekStart: Date.parse(`${startDayKey}T00:00:00.000Z`), startDayKey, endDayKey })
export const SHEETS = [
  sheet('old-nov', 'old-login', '2026-11-01', '2026-11-15'),
  sheet('new-nov', 'new-login', '2026-11-01', '2026-11-15'),
  sheet('old-oct', 'old-login', '2026-10-16', '2026-10-31'),
  sheet('new-dec', 'NEW-LOGIN', '2026-12-01', '2026-12-15'),
  sheet('old-dec', 'old-login', '2026-12-01', '2026-12-15'),
]

export function jobSpellingAndOwnSheetCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  push('jobIdQueryValues', 'a job read under both spellings', [[JOB]], jobIdQueryValues as never)
  push('materialCutOffWarningRows', 'a line in capitals is that job’s line', [cutOffInput(JOB, JOB_IN_CAPITALS)], materialCutOffWarningRows as never)
  push('materialCutOffWarningRows', 'a booking in capitals is that job’s booking', [cutOffInput(JOB_IN_CAPITALS, JOB, 'draft')], materialCutOffWarningRows as never)
  push('managerSiteBookingDisplayTitle', 'a job stored in capitals', [{ locationType: 'project', locationId: JOB_IN_CAPITALS }, CUT_OFF.projects], managerSiteBookingDisplayTitle as never)
  for (const [name, data] of Object.entries(LINES))
    for (const timeZone of ['Europe/London', 'America/New_York']) push('parseMaterialLineDocument', `${name}, ${timeZone}`, ['M1', json(data), { timeZone }], parseMaterialLineDocument as never)
  push('ownTimesheetPerPeriod', 'two sheets of one pay run', [SHEETS, 'new-login'], ownTimesheetPerPeriod as never)
  push('ownTimesheetPerPeriod', 'the same sheets the other way round', [[...SHEETS].reverse(), 'new-login'], ownTimesheetPerPeriod as never)
  push('ownTimesheetPerPeriod', 'no sheets', [[], 'new-login'], ownTimesheetPerPeriod as never)
  return out
}
