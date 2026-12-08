/**
 * Rulebook 1.118.0 §6 (P16): the contract fixtures iOS and Android compare against are the golden days, exactly as web
 * `buildDailyOverview` hands them to the rulebook's `dailyOverviewDay`, and their expected output is what web shows.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { dailyOverviewDay, dailyOverviewSettings, type DailyOverviewDayInput, type DailyOverviewSettings } from '@/lib/canonical'
import { dateFromDayKeyInZone, dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { dailyOverviewDayInputFrom } from './buildDailyOverview'
import { DAILY_OVERVIEW_DAY_SAMPLES_FILE, dailyOverviewDaySamplesJson } from './dailyOverviewDaySamples'
import { goldenCases } from './dailyOverviewGolden.fixtures'

/** A calendar day key `days` later (plain calendar arithmetic). */
function shiftDayKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

const contract = JSON.parse(readFileSync(path.join(process.cwd(), 'lib/canonical/cross-platform-contract.json'), 'utf8')) as {
  dailyOverviewDays: Array<{ name: string; settingsInput: unknown; settingsExpected: unknown; input: unknown; expected: unknown }>
}

test('the plain-input samples on disk are the golden days as buildDailyOverview passes them (regenerate with --write)', () => {
  assert.equal(readFileSync(path.join(process.cwd(), DAILY_OVERVIEW_DAY_SAMPLES_FILE), 'utf8'), dailyOverviewDaySamplesJson())
})

test('every golden day is a contract case, in the same order', () => {
  assert.deepEqual(
    contract.dailyOverviewDays.map((entry) => entry.name),
    goldenCases().map((entry) => entry.name)
  )
})

for (const entry of goldenCases()) {
  test(`contract case equals what web computes: ${entry.name}`, () => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      const input = dailyOverviewDayInputFrom(entry.params)
      const direct = JSON.parse(JSON.stringify(dailyOverviewDay(input)))
      // The same day from the JSON text iOS and Android read (no Date, no undefined).
      const fromJson = JSON.parse(JSON.stringify(dailyOverviewDay(JSON.parse(JSON.stringify(input)))))
      assert.deepEqual(fromJson, direct)
      const fixture = contract.dailyOverviewDays.find((row) => row.name === entry.name)!
      assert.deepEqual(fixture.input, JSON.parse(JSON.stringify(input)))
      assert.deepEqual(fixture.expected, direct)
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
}

/**
 * Review of #548: a caller may send only the bookings near the day. The window the hand-off states — every labour,
 * manager-site and subcontractor booking stored from 00:00 the day before to 24:00 the day after (organisation zone),
 * and every leave record that covers the day — gives the same day as sending every document; so does the tight
 * window (the bookings on the day itself).
 */
for (const entry of goldenCases()) {
  test(`a caller may send only bookings within a day either side: ${entry.name}`, () => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      const input = JSON.parse(JSON.stringify(dailyOverviewDayInputFrom(entry.params))) as DailyOverviewDayInput
      const full = dailyOverviewDay(input)
      const zone = input.timeZone
      const from = dateFromDayKeyInZone(shiftDayKey(input.dayKey, -1), zone).getTime()
      const to = dateFromDayKeyInZone(shiftDayKey(input.dayKey, 2), zone).getTime()
      const near = <T extends { date?: string | null }>(rows: readonly T[]) =>
        rows.filter((row) => {
          const ms = Date.parse(String(row.date ?? ''))
          return Number.isFinite(ms) && ms >= from && ms < to
        })
      const onDay = <T extends { date?: string | null }>(rows: readonly T[]) =>
        rows.filter((row) => row.date && dayKeyInZone(new Date(row.date), zone) === input.dayKey)
      const holidays = input.holidays.filter((h) => {
        const row = h as { startDayKey?: string; endDayKey?: string }
        return !row.startDayKey || !row.endDayKey || (row.startDayKey <= input.dayKey && input.dayKey <= row.endDayKey)
      })
      const windowed = {
        ...input,
        bookings: near(input.bookings),
        managerSiteBookings: near(input.managerSiteBookings),
        subcontractorBookings: near(input.subcontractorBookings ?? []),
        holidays,
      }
      assert.ok(windowed.bookings.length < input.bookings.length, 'the window drops bookings')
      assert.deepEqual(dailyOverviewDay(windowed), full)
      const tight = {
        ...windowed,
        bookings: onDay(input.bookings),
        managerSiteBookings: onDay(input.managerSiteBookings),
        subcontractorBookings: onDay(input.subcontractorBookings ?? []),
      }
      assert.deepEqual(dailyOverviewDay(tight), full)
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
}

/**
 * Review of #548: `dailyOverviewSettings` is packed, so iOS and Android take the day's settings from the organisation
 * document the same way; fed into `dailyOverviewDay` (with the region's bank holidays) they give the recorded day.
 */
for (const entry of goldenCases()) {
  test(`settings from the organisation document give the recorded day: ${entry.name}`, () => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      const input = JSON.parse(JSON.stringify(dailyOverviewDayInputFrom(entry.params))) as DailyOverviewDayInput
      const settings = dailyOverviewSettings(entry.settingsInput) as DailyOverviewSettings
      assert.ok(settings)
      const fixture = contract.dailyOverviewDays.find((row) => row.name === entry.name)!
      assert.deepEqual(fixture.settingsInput, entry.settingsInput)
      assert.deepEqual(fixture.settingsExpected, JSON.parse(JSON.stringify(settings)))
      const day = dailyOverviewDay({ ...input, settings: { ...settings, bankHolidayDayKeys: input.settings.bankHolidayDayKeys } })
      assert.deepEqual(JSON.parse(JSON.stringify(day)), fixture.expected)
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
}
