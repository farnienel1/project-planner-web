/**
 * Rulebook 1.121.3 §6: Daily Overview's hours as text (`labourHoursText`, `standardWorkedHoursText`,
 * `overtimeWorkedHoursText`) and its "Annual leave" rows (`leaveRows`) come from the rulebook. Before 1.121.3 the web
 * screen made them itself: `formatHoursLabel` over the figures, and per leave record `overviewHolidayName` with the
 * store's users, operatives and same-email ids plus `leaveHalfDayLabel` under the screen's `settings.payrollPolicy`.
 * This proves, on every golden day, that the rulebook's text is exactly what the screen printed.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyOverviewSettings, leaveHalfDayLabel } from '@/lib/canonical'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { formatHoursLabel } from '@/lib/scheduling/paidHours'
import { buildDailyOverview } from './buildDailyOverview'
import { goldenCases } from './dailyOverviewGolden.fixtures'
import { overviewHolidayName } from './dailyOverviewToday'

let leaveRowsCompared = 0
let halfDayRowsCompared = 0

for (const entry of goldenCases()) {
  test(`1.121.3 shown text equals the screen's own text before 1.121.3: ${entry.name}`, () => {
    setActiveOrganizationTimeZone(entry.activeZone)
    try {
      const model = buildDailyOverview(entry.params)
      // The screen's settings (`useDailyOverviewModel` → `dailyOverviewSettings` for the day shown).
      const screenSettings = dailyOverviewSettings(entry.settingsInput)
      assert.ok(screenSettings)
      const { users, operatives, userIdAliases } = entry.params

      assert.equal(model.labourHoursText, formatHoursLabel(model.labourHours))
      assert.equal(model.standardWorkedHoursText, formatHoursLabel(model.standardWorkedHours))
      assert.equal(model.overtimeWorkedHoursText, formatHoursLabel(model.overtimeWorkedHours))
      // Title, stat and overtime fallback exactly as rendered.
      assert.equal(`${model.labourHoursText}h booked`, `${formatHoursLabel(model.labourHours)}h booked`)

      assert.equal(model.leaveRows.length, model.holidays.length)
      model.holidays.forEach((holiday, index) => {
        assert.deepEqual(model.leaveRows[index], {
          id: holiday.id,
          personName: overviewHolidayName(holiday, users, operatives, userIdAliases),
          slotLabel: leaveHalfDayLabel(holiday.timeSlot, screenSettings.payrollPolicy),
        })
        leaveRowsCompared += 1
        if (model.leaveRows[index].slotLabel !== 'Full day') halfDayRowsCompared += 1
      })
    } finally {
      setActiveOrganizationTimeZone(null)
    }
  })
}

test('1.121.3 the golden days include leave rows, half days among them', () => {
  assert.ok(leaveRowsCompared > 0, 'no leave rows compared')
  assert.ok(halfDayRowsCompared > 0, 'no half-day leave rows compared')
})
