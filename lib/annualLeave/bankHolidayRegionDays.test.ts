import assert from 'node:assert/strict'
import test from 'node:test'
import { loadBankHolidays } from './bankHolidays.ts'
import { BANK_HOLIDAY_DAY_KEYS_2026, NAGER_ROWS_2026 } from './bankHolidayNagerRows.fixture.ts'

/**
 * Today's web answer (before rulebook 1.121.0 moved the rule into `lib/canonical`): which 2026 days are bank holidays
 * for each stored region value, from Nager rows served by `/api/bank-holidays`. Recorded first so moving the rule can
 * be checked against it unchanged.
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
  test(`bank holidays for region ${region} (2026): today's web answer`, async () => {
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
