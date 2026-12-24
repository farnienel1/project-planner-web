/**
 * P542 golden record: the Weekly report's timesheet weeks and check-line sheets exactly as web's own loader gave them at
 * rulebook 1.147.0, before the rule moved to `weeklyReportTimesheetInputs`. `p542Golden.json` was written by that old code
 * and is never regenerated from the new one. Its four companies cover revisions, late extras, a pay-change marker,
 * reopened and exported-then-changed sheets, a missing signed copy, former ids, same-email accounts, a PAYE switch,
 * both pay-run modes and four time zones. Moments are recorded as epoch milliseconds.
 * One stored date in company 4243 is a Timestamp where the random company had a bare number of seconds: the old code read
 * that as 1970, `documentInstantMs` reads the right day, and no app writes one.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, test } from 'node:test'
import { weeklyReportTimesheetReads } from '../canonical'
import { dayKey } from '../ios-parity/londonTime'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { setActiveOrganizationIdentity } from '../staff/activeOrganizationIdentity'
import { weeklyReportTimesheetLoad, type WeeklyReportTimesheetLoadInput } from './loadTimesheetFeed'

type StoredCase = { input: Record<string, unknown> & { seed: number }; expected: unknown }
type LoadedCase = Omit<WeeklyReportTimesheetLoadInput, 'timeZone' | 'bookingsCoverFromDayKey'> & {
  zone: string
  identity: { organizationId: string; creatorUserId: string } | null
  coverFrom: string | null
  docs: Array<{ id: string; data: Record<string, unknown> }>
}

/** `{ __d }` is a Date and `{ __ts }` a stored Firestore Timestamp. */
function decode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(decode)
  const row = value as Record<string, unknown>
  if ('__d' in row) return new Date(row.__d as number)
  if ('__ts' in row) {
    const ms = row.__ts as number
    return { toDate: () => new Date(ms), toMillis: () => ms, seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 }
  }
  return Object.fromEntries(Object.entries(row).map(([key, entry]) => [key, decode(entry)]))
}

/** Dates and full ISO moments as epoch ms, and no undefined, so the record does not depend on how a moment is held. */
function plain(value: unknown): unknown {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return Date.parse(value)
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(plain)
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, plain(entry)]))
}

/**
 * 1.167.0: a sheet also names its export and its revision, which the old loader left out: what they pay is settled
 * (`timesheetEntryDecision`). Each is checked against the row's own status and revision, then taken off for the record.
 */
function asRecorded(value: unknown): unknown {
  const result = value as { sheets: Array<{ sheet: Record<string, unknown> | null; status: { exportedAtMs: number | null } | null; revision: number }> }
  const sheets = result.sheets.map((row) => {
    if (!row.sheet) return row
    const { exportedAt, revision, ...sheet } = row.sheet
    assert.deepEqual([exportedAt ?? null, revision ?? 0], [row.status?.exportedAtMs ?? null, row.revision])
    return { ...row, sheet }
  })
  return { ...result, sheets }
}

const { cases } = JSON.parse(readFileSync(new URL('./p542Golden.json', import.meta.url), 'utf8')) as { cases: StoredCase[] }

after(() => {
  setActiveOrganizationTimeZone(null)
  setActiveOrganizationIdentity(null)
})

for (const { input, expected } of cases) {
  test(`P542 golden: company ${input.seed} gives the weeks and sheets the old loader gave`, (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-05T23:07:09.125Z') })
    const { zone, identity, coverFrom, docs, ...load } = decode(input) as LoadedCase
    setActiveOrganizationTimeZone(zone)
    setActiveOrganizationIdentity(identity)
    const reads = weeklyReportTimesheetReads({
      users: load.users,
      range: { startDayKey: dayKey(load.rangeStart, zone), endDayKey: dayKey(load.rangeEnd, zone) },
      invoicing: load.invoicing,
      timeZone: zone,
    } as unknown as Parameters<typeof weeklyReportTimesheetReads>[0])
    const ids = new Set(reads.flatMap((read) => read.userIds))
    const storedSheets = docs.filter((row) => ids.has(String(row.data.userId)))
    for (const order of [storedSheets, [...storedSheets].reverse()]) {
      const result = weeklyReportTimesheetLoad({ ...load, storedSheets: order, timeZone: zone, bookingsCoverFromDayKey: coverFrom })
      assert.deepEqual(asRecorded(plain(result)), expected)
    }
  })
}
