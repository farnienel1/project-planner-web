import assert from 'node:assert/strict'
import test from 'node:test'
import { BANK_HOLIDAY_DEFAULT_REGION, loadBankHolidays } from './bankHolidays.ts'
import { BANK_HOLIDAY_DAY_KEYS_2026, BANK_HOLIDAY_DAY_KEYS_2026_BEFORE_1_121_5, NAGER_ROWS_2026 } from './bankHolidayNagerRows.fixture.ts'

/**
 * Web's answer: which 2026 days are bank holidays for each stored region value, from Nager rows served by
 * `/api/bank-holidays`. Recorded before rulebook 1.121.0 moved the rule into `lib/canonical`, so the move was checked
 * against it unchanged; 1.121.5 changes only a bare GB / UK (owner decision 8 Dec, see below).
 */

function serveNager(): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input), 'http://localhost')
    const country = url.searchParams.get('country') || ''
    const year = url.searchParams.get('year')
    const rows = year === '2026' ? NAGER_ROWS_2026[country] : []
    return new Response(JSON.stringify(rows ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

for (const [region, expected] of Object.entries(BANK_HOLIDAY_DAY_KEYS_2026)) {
  test(`bank holidays for region ${region} (2026)`, async () => {
    const restore = serveNager()
    try {
      const holidays = await loadBankHolidays(region, [2026])
      assert.deepEqual(
        holidays.map((holiday) => holiday.date),
        expected
      )
    } finally {
      restore()
    }
  })
}

test('bank holidays (2026): a repeated date keeps its first name; a lower-case stored region reads the same', async () => {
  const restore = serveNager()
  try {
    const england = await loadBankHolidays('gb-eng-wls', [2026])
    assert.deepEqual(
      england.map((holiday) => holiday.date),
      BANK_HOLIDAY_DAY_KEYS_2026['GB-ENG-WLS']
    )
    assert.equal(england.find((holiday) => holiday.date === '2026-12-25')?.name, 'Christmas Day')
    const ireland = await loadBankHolidays('IE', [2026])
    assert.equal(ireland.find((holiday) => holiday.date === '2026-02-02')?.name, 'Lá Fhéile Bríde')
  } finally {
    restore()
  }
})

test('1.121.5 (owner decision 8 Dec): a bare GB / UK is every nation; was England & Wales; the default stays England & Wales', async () => {
  const restore = serveNager()
  try {
    for (const region of ['GB', 'UK', 'gb']) {
      const now = (await loadBankHolidays(region, [2026])).map((holiday) => holiday.date)
      const before = BANK_HOLIDAY_DAY_KEYS_2026_BEFORE_1_121_5[region.toUpperCase()]
      // Old expectation: England & Wales only.
      assert.deepEqual(before, BANK_HOLIDAY_DAY_KEYS_2026['GB-ENG-WLS'])
      // New expectation: every nation, so the Scottish and Northern Irish days are added and nothing is removed.
      assert.deepEqual(now, BANK_HOLIDAY_DAY_KEYS_2026.GB)
      assert.deepEqual(
        now.filter((day) => !before.includes(day)),
        ['2026-01-02', '2026-03-17', '2026-07-13', '2026-08-03', '2026-10-05', '2026-11-30']
      )
      assert.ok(before.every((day) => now.includes(day)))
    }
    // A company with no region and no country (blank value, the default) still gets England & Wales.
    assert.equal(BANK_HOLIDAY_DEFAULT_REGION, 'GB-ENG-WLS')
    assert.deepEqual(
      (await loadBankHolidays('', [2026])).map((holiday) => holiday.date),
      BANK_HOLIDAY_DAY_KEYS_2026['GB-ENG-WLS']
    )
    assert.deepEqual(
      (await loadBankHolidays(BANK_HOLIDAY_DEFAULT_REGION, [2026])).map((holiday) => holiday.date),
      BANK_HOLIDAY_DAY_KEYS_2026['GB-ENG-WLS']
    )
  } finally {
    restore()
  }
})
