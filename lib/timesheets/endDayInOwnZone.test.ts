/** The last day of a stored timesheet without `weekEndKey` (older ones) is a day on the company's own calendar. */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime.ts'
import { FakeTimestamp, loadWithFakeFirestore } from '../testing/firestoreFake.ts'

const { timesheetStateRowsFromDocs } = loadWithFakeFirestore<typeof import('./timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')
afterEach(() => setActiveOrganizationTimeZone(null))

test('1 to 15 June stays 1 to 15 June east and west of London', () => {
  for (const zone of ['Europe/London', 'Europe/Madrid', 'America/New_York', 'Australia/Sydney']) {
    setActiveOrganizationTimeZone(zone)
    const at = (day: string) => FakeTimestamp.fromDate(dateFromDayKeyInZone(day, zone))
    const [row] = timesheetStateRowsFromDocs('ann', [{ id: 'timesheet_ann_1', data: { userId: 'ann', weekStart: at('2025-06-01'), weekEnd: at('2025-06-15'), exportedAt: at('2025-06-20') } }])
    assert.equal(row.endDayKey, '2025-06-15', zone)
  }
})
