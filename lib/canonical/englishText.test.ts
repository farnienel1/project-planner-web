import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyOverviewDay } from './dailyOverview'
import { formatLongDayKey } from './dayKeys'
import {
  compareEnglishText,
  englishDayKeyText,
  englishGroupedNumber,
  englishInstantDayText,
  englishInstantStampText,
} from './englishText'
import { MATERIAL_CATALOGUE_CSV_TOO_MANY_ROWS_MESSAGE } from './materialCatalogueCsv'
import { formatMaterialDeliveryRequired } from './materialDelivery'
import { organizationEraseDateLabel } from './organizationDeletion'
import { reportGeneratedText } from './reportHeader'
import { subcontractorDocumentExpiryDateText } from './subcontractorDocuments'
import { variationDateText } from './variations'

/**
 * Rulebook 1.121.0 §1: text the rulebook returns is built from fixed English words. These are the texts Node 20
 * (ICU 78) printed with `Intl` before 1.121.0, so web did not change; the iPhone's engine now prints the same.
 */

/** Runs `body` with `Intl.DateTimeFormat#format` and `toLocaleString` broken, proving the text does not come from them. */
function withoutIntlText<T>(body: () => T): T {
  const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!
  const numberLocale = Number.prototype.toLocaleString
  const dateLocale = Date.prototype.toLocaleDateString
  Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
    configurable: true,
    get() {
      return () => 'INTL TEXT'
    },
  })
  Number.prototype.toLocaleString = () => 'INTL TEXT'
  Date.prototype.toLocaleDateString = () => 'INTL TEXT'
  try {
    return body()
  } finally {
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', format)
    Number.prototype.toLocaleString = numberLocale
    Date.prototype.toLocaleDateString = dateLocale
  }
}

test('1.121.0 englishText: day keys in each style, September as "Sept", an out-of-range day rolled over, junk empty', () => {
  assert.equal(englishDayKeyText('2026-11-17', 'weekdayDayMonthYear'), 'Tuesday, 17 November 2026')
  assert.equal(englishDayKeyText('2026-11-17', 'weekdayDayMonth'), 'Tuesday 17 November')
  assert.equal(englishDayKeyText('2026-11-17', 'dayMonthYear'), '17 November 2026')
  assert.equal(englishDayKeyText('2026-09-06', 'dayShortMonthYear'), '6 Sept 2026')
  assert.equal(englishDayKeyText('2026-02-31', 'weekdayDayMonthYear'), 'Tuesday, 3 March 2026')
  assert.equal(englishDayKeyText('2028-02-29', 'weekdayDayMonth'), 'Tuesday 29 February')
  assert.equal(englishDayKeyText('17/11/2026', 'dayMonthYear'), '')
  assert.equal(englishDayKeyText('', 'dayMonthYear'), '')
})

test('1.121.0 englishText: instants read in the zone (day and 24-hour clock), unknown zone still throws', () => {
  const lateUtc = new Date(Date.UTC(2026, 10, 17, 23, 30))
  assert.equal(englishInstantDayText(lateUtc, 'Europe/London', 'dayShortMonthYear'), '17 Nov 2026')
  assert.equal(englishInstantDayText(lateUtc, 'Australia/Sydney', 'weekdayDayMonth'), 'Wednesday 18 November')
  assert.equal(englishInstantStampText(new Date(Date.UTC(2026, 5, 6, 13, 5)), 'Europe/London'), '6 Jun 2026, 14:05')
  assert.equal(englishInstantStampText(new Date(Date.UTC(2026, 5, 6, 23, 0)), 'Europe/London'), '7 Jun 2026, 00:00')
  assert.throws(() => englishInstantDayText(lateUtc, 'Not/AZone', 'dayMonthYear'), RangeError)
})

test('1.121.0 englishText: grouped numbers and engine-free name order', () => {
  assert.equal(englishGroupedNumber(10000), '10,000')
  assert.equal(englishGroupedNumber(1234567), '1,234,567')
  assert.equal(englishGroupedNumber(999), '999')
  assert.equal(englishGroupedNumber(-1234.5), '-1,234.5')
  const names = ['zoe', 'Émile', 'Ada', 'ada', 'Bank Station', "O'Brien", 'Oakes', 'Smith-Jones', 'Smithers', '10 Downing St']
  assert.deepEqual([...names].sort(compareEnglishText), [
    '10 Downing St',
    'Ada',
    'ada',
    'Bank Station',
    'Émile',
    "O'Brien",
    'Oakes',
    'Smith-Jones',
    'Smithers',
    'zoe',
  ])
  assert.equal(compareEnglishText('Same', 'Same'), 0)
})

test('1.121.0: every rulebook text that used Intl reads the same with Intl text switched off', () => {
  const texts = withoutIntlText(() => ({
    formatLongDayKey: formatLongDayKey('2026-10-12', 'Europe/London'),
    variationDateText: variationDateText(Date.UTC(2026, 10, 15, 10), 'Europe/London'),
    variationDateTextBadZone: variationDateText(Date.UTC(2026, 8, 15, 10), 'Not/AZone'),
    subcontractorDocumentExpiryDateText: subcontractorDocumentExpiryDateText('2027-03-03'),
    organizationEraseDateLabel: organizationEraseDateLabel(Date.UTC(2027, 0, 3, 9), 'Europe/London'),
    organizationEraseDateLabelBadZone: organizationEraseDateLabel(Date.UTC(2027, 0, 3, 9), 'Not/AZone'),
    formatMaterialDeliveryRequired: formatMaterialDeliveryRequired(new Date(Date.UTC(2026, 9, 12, 6, 0)), 'Europe/London'),
    reportGenerated: reportGeneratedText({ generatedAtMs: Date.UTC(2026, 10, 6, 14, 5), timeZone: 'Europe/London', userName: 'Sam Smith' })
      .generated,
    dayLabel: dailyOverviewDay({
      dayKey: '2026-11-17',
      now: '2026-11-17T09:00:00.000Z',
      timeZone: 'Europe/London',
      jobs: [],
      bookings: [],
      managerSiteBookings: [],
      holidays: [],
      users: [],
      operatives: [],
      settings: {},
    }).dayLabel,
  }))
  assert.deepEqual(texts, {
    formatLongDayKey: 'Monday 12 October',
    variationDateText: '15 Nov 2026',
    variationDateTextBadZone: '15 Sept 2026',
    subcontractorDocumentExpiryDateText: '3 Mar 2027',
    organizationEraseDateLabel: '3 January 2027',
    organizationEraseDateLabelBadZone: '3 January 2027',
    formatMaterialDeliveryRequired: 'Monday 12 October at 07:00',
    reportGenerated: '6 Nov 2026, 14:05 by Sam Smith',
    dayLabel: 'Tuesday, 17 November 2026',
  })
  assert.equal(MATERIAL_CATALOGUE_CSV_TOO_MANY_ROWS_MESSAGE, 'That CSV has more than 10,000 rows. Split it into smaller files.')
})
