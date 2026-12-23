/**
 * P16 step 1: Daily Overview's whole output, locked before the builder moves into the rulebook. The expected models in
 * `dailyOverviewGolden.expected.json` were recorded from `buildDailyOverview` on `main` (dc136e15, rulebook 1.117.1)
 * and are never edited: a move that changes any number, name, text, row or order on Daily Overview or the Home team
 * panels fails here. Later rulebook versions only add keys (1.120.0 `overtimeText`; 1.121.3 `labourHoursText`,
 * `standardWorkedHoursText`, `overtimeWorkedHoursText`, `leaveRows`; 1.161.0 `unbookedRows`); every key recorded before stays as it was.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { buildDailyOverview } from './buildDailyOverview'
import { goldenCases, goldenJson } from './dailyOverviewGolden.fixtures'

const expected = JSON.parse(
  readFileSync(path.join(process.cwd(), 'lib/daily-overview/dailyOverviewGolden.expected.json'), 'utf8')
) as Record<string, unknown>

test('every golden case has a recorded model, and nothing else is recorded', () => {
  assert.deepEqual(Object.keys(expected).sort(), goldenCases().map((entry) => entry.name).sort())
})

for (const entry of goldenCases()) {
  test(`golden Daily Overview: ${entry.name}`, () => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      assert.deepEqual(goldenJson(buildDailyOverview(entry.params)), expected[entry.name])
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
}
