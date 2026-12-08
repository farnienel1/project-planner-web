import assert from 'node:assert/strict'
import test from 'node:test'
import { NAGER_ROWS_2026 } from '../annualLeave/bankHolidayNagerRows.fixture'
import { bankHolidayDayKeysForRegion, bankHolidayNagerCountry, bankHolidaysForRegion, nagerHolidayMatchesRegion } from './bankHolidayRegions'

/** Rulebook 1.121.0 §4.1: the bank-holiday region rule, moved from web `lib/annualLeave/bankHolidays.ts` unchanged. */

test('1.121.0 bank holidays: the Nager country for a stored region value', () => {
  assert.equal(bankHolidayNagerCountry(''), 'GB')
  assert.equal(bankHolidayNagerCountry('uk'), 'GB')
  assert.equal(bankHolidayNagerCountry('GB-SCT'), 'GB')
  assert.equal(bankHolidayNagerCountry('ie'), 'IE')
})

test('1.121.0 bank holidays: several years in any order, junk rows and a lower-case region', () => {
  const rows = [
    { date: '2027-01-01', localName: "New Year's Day", countryCode: 'GB', global: true },
    null,
    ...NAGER_ROWS_2026.GB,
    undefined,
    { date: '2025-12-25', name: 'Christmas Day', countryCode: 'GB', global: true },
  ]
  const keys = bankHolidayDayKeysForRegion(rows, 'gb-sct')
  assert.equal(keys[0], '2025-12-25')
  assert.equal(keys[keys.length - 1], '2027-01-01')
  assert.ok(keys.includes('2026-11-30') && !keys.includes('2026-04-06'))
  assert.deepEqual(bankHolidayDayKeysForRegion(null, 'GB'), [])
})

test('1.121.0 bank holidays: a repeated date that only the second row matches is still a holiday, under that name', () => {
  const rows = [
    { date: '2026-08-03', localName: 'Scottish summer', countryCode: 'GB', global: false, counties: ['GB-SCT'] },
    { date: '2026-08-03', localName: 'Test England day', countryCode: 'GB', global: false, counties: ['GB-ENG'] },
  ]
  assert.deepEqual(bankHolidaysForRegion(rows, 'GB-ENG-WLS'), [{ dayKey: '2026-08-03', name: 'Test England day' }])
  assert.deepEqual(bankHolidaysForRegion(rows, 'GB-SCT'), [{ dayKey: '2026-08-03', name: 'Scottish summer' }])
})

test('1.121.0 bank holidays: web answers kept where the iPhone differs today (reported for the owner)', () => {
  const easterMonday = { date: '2026-04-06', localName: 'Easter Monday', countryCode: 'GB', global: false, counties: ['GB-ENG', 'GB-WLS', 'GB-NIR'] }
  const andrew = { date: '2026-11-30', localName: "Saint Andrew's Day", countryCode: 'GB', global: false, counties: ['GB-SCT'] }
  // A bare GB value ("United Kingdom (all nations)" in the region list) reads as England & Wales; iOS takes every nation.
  assert.equal(nagerHolidayMatchesRegion(easterMonday, 'GB'), true)
  assert.equal(nagerHolidayMatchesRegion(andrew, 'GB'), false)
  // A country-wide region outside GB drops a state holiday; iOS keeps it.
  const patriots = NAGER_ROWS_2026.US.find((row) => row.date === '2026-04-20')!
  assert.equal(nagerHolidayMatchesRegion(patriots, 'US'), false)
  // A non-global row without counties applies to every region; iOS drops it for a GB region with subdivisions.
  assert.equal(nagerHolidayMatchesRegion({ date: '2026-06-15', localName: 'x', countryCode: 'GB', global: false, counties: [] }, 'GB-SCT'), true)
})
