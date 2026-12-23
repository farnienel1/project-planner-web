/** Home "Who's on today": an unbooked person's row is their name, with the missing hours in the Hours column. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { WhosOnTodayCard } from '@/components/home/dashboard/WhosOnTodayCard'
import { whosOnRows } from '@/components/home/dashboard/whosOnRows'
import { buildDailyOverview } from '@/lib/daily-overview/buildDailyOverview'
import { goldenCases } from '@/lib/daily-overview/dailyOverviewGolden.fixtures'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'

test('unbooked rows: the name alone, the hours as text, in the order Daily Overview lists them', () => {
  let seen = 0
  const wordings = new Set<string>()
  for (const entry of goldenCases()) {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      const model = buildDailyOverview(entry.params)
      const rows = whosOnRows({ model, unbookedReady: true, users: entry.params.users, userIdAliases: entry.params.userIdAliases })
      const unbooked = rows.filter((row) => row.kind === 'unbooked')
      // The older text says the same person and hours, in the same order (Daily Overview's own screen is unchanged).
      assert.deepEqual(unbooked.map((row) => `${row.name} (missing ${row.missingHours})`), model.unbookedNames, entry.name)
      assert.ok(rows.every((row) => !row.name.includes('(missing')))
      for (const [index, row] of unbooked.entries()) {
        const person = model.unbookedRows[index]
        // The rulebook's wording: "Not fully booked" with a booking that day, else "Nothing booked".
        assert.equal(row.booking, person.bookingText, entry.name)
        assert.match(row.missingHoursSpoken ?? '', /^[\d.]+ hours? missing$/)
        wordings.add(row.booking)
      }
      assert.equal(new Set(rows.map((row) => row.key)).size, rows.length)
      assert.deepEqual(whosOnRows({ model, unbookedReady: false, users: entry.params.users }).filter((row) => row.kind === 'unbooked'), [])
      seen += unbooked.length
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  }
  assert.ok(seen > 5)
  assert.deepEqual([...wordings].sort(), ['Not fully booked', 'Nothing booked'])
})

test('the Hours cell shows a minus and the hours, and a screen reader hears "8 hours missing"', () => {
  const base = { booking: 'Nothing booked', kind: 'unbooked' as const, typeLabel: 'Unbooked', tone: 'red' as const, hours: '—', time: '—' }
  const html = renderToStaticMarkup(
    createElement(WhosOnTodayCard, {
      rows: [
        { ...base, key: 'a', name: 'Dan Wood', missingHours: '8h', missingHoursSpoken: '8 hours missing' },
        { ...base, key: 'b', name: 'Eve One', missingHours: '1h', missingHoursSpoken: '1 hour missing' },
        { ...base, key: 'c', name: 'Bob Booked', kind: 'booked', hours: '7.25h' },
      ],
    })
  )
  assert.match(html, /<span class="missing" aria-hidden="true">\u22128h<\/span><span class="sr-only">8 hours missing<\/span>/)
  assert.match(html, /<span class="sr-only">1 hour missing<\/span>/)
  assert.match(html, />7\.25h</)
  assert.match(html, />DW</) // initials from the name alone
})
