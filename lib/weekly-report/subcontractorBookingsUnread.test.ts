/** Sub contractor bookings that could not be read are never shown as "none booked". */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { WhosOnTodayCard } from '../../components/home/dashboard/WhosOnTodayCard.tsx'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('no page empties its sub contractors because the read failed; each says "Failed to load bookings"', () => {
  for (const path of [
    'components/daily-overview/DailyOverviewScreen.tsx',
    'components/home/HomeScreen.tsx',
    'app/dashboard/site-map/page.tsx',
    'components/projects/scheduling/ProjectScheduleWeekOverview.tsx',
  ]) {
    const source = read(path)
    assert.match(source, /\(error\) => (\{\s+)?set\w+Error\(plainErrorMessage\(error, 'Failed to load bookings'\)\)/, path)
    assert.doesNotMatch(source, /\(\) => (\{\s+)?setSubcontractorBookings\(\[\]\)(,|\)\s*$)/m, path)
  }
  assert.match(read('components/daily-overview/DailyOverviewScreen.tsx'), /\{bookingsError \|\| subcontractorBookingsError\}/)
  assert.match(read('app/dashboard/site-map/page.tsx'), /role="alert"><ErrorBanner message=\{subcontractorBookingsError\}/)
  assert.match(read('components/projects/scheduling/ProjectScheduleWeekOverview.tsx'), /role="alert"><ErrorBanner message=\{subBookingsError\}/)
  assert.match(read('components/home/HomeScreen.tsx'), /<WhosOnTodayCard rows=\{whosOn\} failed=\{subcontractorBookingsError\} \/>/)
  assert.match(read('components/projects/features/ProjectActiveUsersSection.tsx'), /managerBookingsError\) \?\? subBookingsError/)
})

test('"Who\'s on today" on Home says it above the rows, and never "nobody" when it does not know', () => {
  const card = (props: Parameters<typeof WhosOnTodayCard>[0]) => renderToString(createElement(WhosOnTodayCard, props))
  const row = { key: 'k', name: 'Firm Ltd', booking: 'Station Road', kind: 'subcontractor', tone: 'sub', typeLabel: 'Sub contractor', hours: '8h', time: '' } as never
  const failed = 'Failed to load bookings. The server refused it.'
  assert.match(card({ rows: [row], failed }), /role="alert">Failed to load bookings\. The server refused it\.<\/p>.*Firm Ltd/)
  assert.doesNotMatch(card({ rows: [], failed }), /Nobody is on/)
  assert.match(card({ rows: [] }), /Nobody is on Daily overview today\./)
  assert.doesNotMatch(card({ rows: [row] }), /role="alert"/)
})
