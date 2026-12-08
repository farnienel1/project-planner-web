/**
 * Rulebook 1.118.0 §6 (P16): the golden Daily Overview days (`dailyOverviewGolden.fixtures.ts`) as the rulebook's
 * plain `dailyOverviewDay` input, exactly as `buildDailyOverview` hands them to it. Written to
 * `lib/canonical/daily-overview-day-samples.json`, from which `cross-platform-contract.json` takes its
 * `dailyOverviewDays` fixtures (input and expected output) for iOS and Android.
 *
 *   npx tsx lib/daily-overview/dailyOverviewDaySamples.ts --write
 *
 * `dailyOverviewDayContract.test.ts` fails when the file on disk differs from what this builds.
 */

import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { dailyOverviewDayInputFrom } from './buildDailyOverview'
import { goldenCases } from './dailyOverviewGolden.fixtures'

export const DAILY_OVERVIEW_DAY_SAMPLES_FILE = 'lib/canonical/daily-overview-day-samples.json'

export function dailyOverviewDaySamplesJson(): string {
  const samples = goldenCases().map((entry) => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      return {
        name: entry.name,
        settingsInput: entry.settingsInput,
        input: JSON.parse(JSON.stringify(dailyOverviewDayInputFrom(entry.params))),
      }
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
  // One line per case: machine data, read by the contract builder (the contract itself is indented).
  return `[\n${samples.map((sample) => JSON.stringify(sample)).join(',\n')}\n]\n`
}

if (process.argv.includes('--write')) {
  writeFileSync(path.join(process.cwd(), DAILY_OVERVIEW_DAY_SAMPLES_FILE), dailyOverviewDaySamplesJson())
  console.log(`wrote ${DAILY_OVERVIEW_DAY_SAMPLES_FILE}`)
}
