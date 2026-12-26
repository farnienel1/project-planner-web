import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { liveOrganizationDetails } from './useLiveOrganizationDetails.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('the live document gives the open company its settings, never another company', () => {
  const data = {
    countryCode: 'GB', bankHolidayRegionId: 'GB-SCT', annualLeaveDefaults: { daysPerYear: 28, startMonth: 4, endMonth: 3 },
    settings: { materialCutOff: { materialOrderCutOff: true, materialCutOffHour: 15, materialCutOffMinute: 30 } },
  }
  const details = liveOrganizationDetails('ORG-A', { organizationId: 'ORG-A', data })
  assert.equal(details?.annualLeaveDefaults.daysPerYear, 28)
  assert.equal(details?.annualLeaveDefaults.startMonth, 4)
  assert.equal(details?.bankHolidayRegionId, 'GB-SCT')
  assert.equal(details?.materialCutOff.materialCutOffHour, 15)
  assert.equal(liveOrganizationDetails('ORG-B', { organizationId: 'ORG-A', data }), null)
  assert.equal(liveOrganizationDetails('ORG-A', { organizationId: 'ORG-A', data: null }), null)
})

test('Home, Annual leave, a person in Team and the bank holidays follow the live settings', () => {
  assert.match(read('components/home/HomeScreen.tsx'), /const orgDetails = liveDetails \?\? readDetails/)
  for (const path of ['components/annual-leave/AnnualLeaveScreen.tsx', 'components/annual-leave/OperativeAnnualLeaveCalendar.tsx']) {
    assert.match(read(path), /const orgLeaveDefaults = liveLeaveDefaults \?\? readLeaveDefaults/, path)
  }
  assert.match(read('components/annual-leave/useOrgBankHolidays.ts'), /const region = live \? live\.bankHolidayRegionId \|\| live\.countryCode \|\| BANK_HOLIDAY_DEFAULT_REGION : readRegion/)
})

// The older `settings.notificationPreferences` is not the cut-off clock (`resolveMaterialCutOffClock`); the phones never read it.
test('the cut-off is settings.materialCutOff alone', () => {
  const cutOff = (settings: Record<string, unknown>) =>
    liveOrganizationDetails('ORG-A', { organizationId: 'ORG-A', data: { settings } })?.materialCutOff
  assert.equal(cutOff({ notificationPreferences: { materialCutOffHour: 11, materialCutOffMinute: 30 } })?.materialCutOffHour, 16)
  assert.equal(cutOff({ notificationPreferences: { materialCutOffHour: 11 }, materialCutOff: { materialCutOffHour: 15 } })?.materialCutOffHour, 15)
})
