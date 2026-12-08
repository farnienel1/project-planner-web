/**
 * Rulebook 1.118.0 §6 (P16): the contract fixtures iOS and Android compare against are the golden days, exactly as web
 * `buildDailyOverview` hands them to the rulebook's `dailyOverviewDay`, and their expected output is what web shows.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { dailyOverviewDay } from '@/lib/canonical'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { dailyOverviewDayInputFrom } from './buildDailyOverview'
import { DAILY_OVERVIEW_DAY_SAMPLES_FILE, dailyOverviewDaySamplesJson } from './dailyOverviewDaySamples'
import { goldenCases } from './dailyOverviewGolden.fixtures'

const contract = JSON.parse(readFileSync(path.join(process.cwd(), 'lib/canonical/cross-platform-contract.json'), 'utf8')) as {
  dailyOverviewDays: Array<{ name: string; input: unknown; expected: unknown }>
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
