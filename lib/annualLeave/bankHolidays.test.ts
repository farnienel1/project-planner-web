import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BANK_HOLIDAY_FETCH_TIMEOUT_MS,
  BankHolidayYearsError,
  NO_BANK_HOLIDAYS,
  bankHolidaySentence,
  countHolidaysInRange,
  holidayMatchesRegion,
  holidayNameOn,
  loadBankHolidays,
} from './bankHolidays.ts'

const easter: Parameters<typeof holidayMatchesRegion>[0] = {
  date: '2026-04-06',
  localName: 'Easter Monday',
  countryCode: 'GB',
  global: false,
  counties: ['GB-ENG', 'GB-WLS', 'GB-NIR'],
}

const andrew: Parameters<typeof holidayMatchesRegion>[0] = {
  date: '2026-11-30',
  localName: "Saint Andrew's Day",
  countryCode: 'GB',
  global: false,
  counties: ['GB-SCT'],
}

test('England and Wales share dates; a bare GB setting is every nation (1.121.5, owner decision 8 Dec)', () => {
  assert.equal(holidayMatchesRegion(easter, 'GB'), true)
  assert.equal(holidayMatchesRegion(easter, 'GB-ENG'), true)
  assert.equal(holidayMatchesRegion(easter, 'GB-ENG-WLS'), true)
  // Was false before 1.121.5 (a bare GB read as England & Wales); now "United Kingdom (all nations)".
  assert.equal(holidayMatchesRegion(andrew, 'GB'), true)
  assert.equal(holidayMatchesRegion(andrew, 'GB-ENG-WLS'), false)
  assert.equal(holidayMatchesRegion(andrew, 'GB-SCT'), true)
  assert.equal(holidayMatchesRegion(easter, 'GB-SCT'), false)
})

test('a named holiday is found on its date and counted inside the leave year', () => {
  const holidays = [{ date: '2026-04-06', name: 'Easter Monday' }]
  assert.equal(holidayNameOn(holidays, new Date(2026, 3, 6)), 'Easter Monday')
  assert.equal(holidayNameOn(holidays, new Date(2026, 3, 7)), null)
  assert.equal(countHolidaysInRange(holidays, new Date(2026, 0, 1), new Date(2026, 11, 31)), 1)
})

test('review of #551: the empty list is one frozen array, the same on every render', () => {
  assert.ok(Object.isFrozen(NO_BANK_HOLIDAYS))
  assert.equal(NO_BANK_HOLIDAYS.length, 0)
})

test('review of #551: a bank-holiday request that hangs fails after the timeout (screens then read it as loaded with none)', async () => {
  assert.equal(BANK_HOLIDAY_FETCH_TIMEOUT_MS, 10_000)
  const original = globalThis.fetch
  let sawSignal = false
  globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      sawSignal = signal instanceof AbortSignal
      signal?.addEventListener('abort', () => reject(signal.reason))
    })) as typeof fetch
  // AbortSignal.timeout's timer does not hold the event loop open; a ref'd timer longer than the timeout does, so the
  // abort always fires before the test runner sees an idle loop.
  const keepAlive = setTimeout(() => {}, 5_000)
  try {
    const started = Date.now()
    await assert.rejects(loadBankHolidays('GB-SCT', [2031], { timeoutMs: 30 }))
    assert.ok(sawSignal, 'the request carries an abort signal')
    assert.ok(Date.now() - started < 5_000)
  } finally {
    clearTimeout(keepAlive)
    globalThis.fetch = original
  }
})

test('one year that does not load leaves the other years, and says that it failed', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: unknown) =>
    String(input).includes('year=2042')
      ? new Response('', { status: 502 })
      : new Response(JSON.stringify([{ date: '2041-12-25', localName: 'Christmas Day', countryCode: 'GB', global: true, counties: null }]), { status: 200 })) as typeof fetch
  try {
    const error = await loadBankHolidays('GB-ENG-WLS', [2041, 2042]).then(() => null, (reason: unknown) => reason)
    assert.ok(error instanceof BankHolidayYearsError)
    assert.deepEqual(error.holidays, [{ date: '2041-12-25', name: 'Christmas Day' }])
    assert.equal(error.message, 'Bank holidays for 2042 did not load.')
  } finally {
    globalThis.fetch = original
  }
})

test('the sentence names what it counted: the leave year, or the year on the calendar', () => {
  const holidays = ['2026-01-01', '2026-04-06', '2026-12-25', '2027-01-01', '2027-03-26'].map((date) => ({ ...easter, date }))
  const leaveYear = countHolidaysInRange(holidays, new Date(2026, 3, 1), new Date(2027, 2, 31))
  assert.match(bankHolidaySentence('england-and-wales', leaveYear), /4 dates loaded for this leave year\./)
  const calendarYear = countHolidaysInRange(holidays, new Date(2026, 0, 1), new Date(2026, 11, 31))
  assert.match(bankHolidaySentence('england-and-wales', calendarYear, '2026'), /3 dates loaded for 2026\./)
  assert.match(bankHolidaySentence('england-and-wales', 0, '2026'), /Dates for 2026 are not loaded yet/)
})
