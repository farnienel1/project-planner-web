import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PAYROLL_POLICY,
  invoicingToFirestore,
  parseInvoicing,
  parsePayrollPolicy,
  payrollPolicyToFirestore,
} from './organizationSettings.ts'
import {
  bankHolidayRegionIdFromSelection,
  bankHolidaySelectionFromStored,
  companyIdentityFirestoreFields,
  countryCodeForCompany,
} from '../orgSetup/orgSetupSettings.ts'
import { notificationPreferenceFieldPatch } from './notificationPreferences.ts'
import { completionFileUrls } from '../tasks/completionFiles.ts'
import { DEFAULT_NOTIFICATION_PREFERENCES } from './notificationPreferences.ts'
import { userNotificationPreferenceFieldPatch } from '../canonical/notificationPreferences.ts'

test('weekend hours save uses iOS payroll field names', () => {
  const policy = {
    ...DEFAULT_PAYROLL_POLICY,
    saturday: {
      ...DEFAULT_PAYROLL_POLICY.saturday,
      allHoursAtMultiplierMode: false,
      definedWindowStart: '08:00',
      definedWindowEnd: '13:00',
      countsAsStandardHours: 5,
      outsideWindowMultiplier: 2,
    },
    sunday: { ...DEFAULT_PAYROLL_POLICY.sunday, sameAsSaturday: true },
    breakPaid: true,
  }
  const written = payrollPolicyToFirestore(policy)
  const saturday = written.saturday as Record<string, unknown>
  assert.equal(written.sundaySameAsSaturday, true)
  assert.equal(saturday.customStandardStart, '08:00')
  assert.equal(saturday.customStandardEnd, '13:00')
  assert.equal(saturday.countsAsHours, 5)
  assert.equal(saturday.outsideStandardWindowMultiplier, 2)
  assert.equal(saturday.useCustomStandardDayWindow, true)
  assert.equal('definedWindowStart' in saturday, false)
  assert.equal('countsAsStandardHours' in saturday, false)
  assert.equal('sameAsSaturday' in (written.sunday as Record<string, unknown>), false)
  assert.equal(written.breakPaid, true)

  const legacy = parsePayrollPolicy({
    saturday: {
      definedWindowStart: '07:00',
      definedWindowEnd: '12:00',
      countsAsStandardHours: 4,
      outsideWindowMultiplier: 1.5,
      allHoursAtMultiplierMode: false,
      allHoursMultiplier: 2,
    },
    sunday: { sameAsSaturday: true, allHoursAtMultiplierMode: true, allHoursMultiplier: 2 },
  })
  assert.equal(legacy.saturday.definedWindowStart, '07:00')
  assert.equal(legacy.saturday.countsAsStandardHours, 4)
  assert.equal(legacy.sunday.sameAsSaturday, true)
  const again = payrollPolicyToFirestore(legacy)
  assert.equal((again.saturday as Record<string, unknown>).customStandardStart, '07:00')
  assert.equal((again.saturday as Record<string, unknown>).countsAsHours, 4)
  assert.equal(again.sundaySameAsSaturday, true)
})

test('payment run rows write startDay and endDay and missing mode is date ranges', () => {
  const parsed = parseInvoicing({
    paymentRunDateRanges: [{ startDate: 1, endDate: 15 }],
  })
  assert.equal(parsed.paymentRunMode, 'date_ranges')
  assert.equal(parsed.paymentRunDateRanges[0].startDay, 1)
  assert.equal(parsed.paymentRunDateRanges[0].endDay, 15)
  const written = invoicingToFirestore(parsed)
  const ranges = written.paymentRunDateRanges as { startDay: number; endDay: number; startDate: number; endDate: number }[]
  assert.equal(ranges[0].startDay, 1)
  assert.equal(ranges[0].endDay, 15)
  assert.equal(ranges[0].startDate, 1)
  assert.equal(ranges[0].endDate, 15)
})

test('payment-run save writes timesheet deadline and notify-at without dropping invoicing fields', () => {
  const parsed = parseInvoicing({
    paymentRunMode: 'date_ranges',
    paymentDates: [20, 5],
    paymentRunDateRanges: [
      { startDate: 1, endDate: 15 },
      { startDate: 16, endDate: 31 },
    ],
    noteToUsers: 'Keep this note',
  })
  const written = invoicingToFirestore(parsed)
  assert.equal(written.noteToUsers, 'Keep this note')
  assert.equal(written.paymentDateMode, 'specific_dates')
  const rows = written.timesheetSubmission as Array<Record<string, unknown>>
  assert.equal(rows[0].notifyDay, 17)
  assert.equal(rows[0].timesheetDeadlineDay, 19)
  assert.equal(rows[0].notifyHour, 8)
  assert.equal(rows[0].timesheetDeadlineHour, 17)
  assert.equal(rows[1].notifyDay, 2)
  assert.equal(rows[1].timesheetDeadlineDay, 4)
  const range = (written.paymentRunDateRanges as Array<Record<string, unknown>>)[0]
  assert.equal(range.startDay, 1)
  assert.equal(range.startDate, 1)
  assert.equal(range.notifyDay, 17)
})

test('company address uses iOS flat fields and does not replace country with the region', () => {
  const fields = companyIdentityFirestoreFields({
    addressLine1: '1 High Street',
    town: 'London',
    postcode: 'SW1A 1AA',
    currency: 'GBP',
    countryCode: 'GB',
    regionSelection: 'GB-ENG',
    documentAbbreviation: 'rm',
  })
  assert.equal(fields.officeAddressLine1, '1 High Street')
  assert.equal(fields.officeCity, 'London')
  assert.equal(fields.officePostcode, 'SW1A 1AA')
  assert.equal(fields.countryCode, 'GB')
  assert.equal(fields.bankHolidayRegionId, 'GB-ENG-WLS')
  assert.equal(fields.currencyCode, 'GBP')
  assert.equal(fields.documentAbbreviation, 'RM')
  assert.equal(countryCodeForCompany('GB-SCT', 'GB'), 'GB')
  assert.equal(bankHolidayRegionIdFromSelection('GB-SCT'), 'GB-SCT')
  assert.equal(bankHolidaySelectionFromStored('GB-ENG-WLS'), 'GB-ENG-WLS')
  assert.equal(bankHolidaySelectionFromStored('GB-ENG'), 'GB-ENG-WLS')
  assert.equal(bankHolidayRegionIdFromSelection(bankHolidaySelectionFromStored('GB-ENG-WLS')), 'GB-ENG-WLS')
  assert.equal(bankHolidaySelectionFromStored('GB-SCT'), 'GB-SCT')
  // 1.121.5 (owner decision 8 Dec): a stored or picked bare GB / UK stays "United Kingdom (all nations)" in the menu
  // and is saved as GB (before, the menu showed and saved England & Wales); nothing, or setup's country GB, is still
  // the default England & Wales.
  assert.equal(bankHolidaySelectionFromStored('GB'), 'GB')
  assert.equal(bankHolidaySelectionFromStored('UK'), 'GB')
  assert.equal(bankHolidaySelectionFromStored(''), 'GB-ENG-WLS')
  assert.equal(bankHolidaySelectionFromStored('IE'), 'IE')
  assert.equal(bankHolidayRegionIdFromSelection('GB'), 'GB-ENG-WLS')
  assert.equal(bankHolidayRegionIdFromSelection(''), 'GB-ENG-WLS')
})

test('notification save patches material keys and leaves other preference keys alone', () => {
  const patch = notificationPreferenceFieldPatch(DEFAULT_NOTIFICATION_PREFERENCES)
  assert.equal(patch['notificationPreferences.materialOrderCutOff'], true)
  assert.equal('notificationPreferences' in patch, false)
  assert.equal('organizationId' in patch, false)
  assert.equal(Object.keys(patch).some((key) => key.includes('bookingConflicts')), false)
})

test('user notification and cut-off saves never write organizationId or push tokens', async () => {
  const toggles = userNotificationPreferenceFieldPatch({ bookingClashes: false })
  assert.equal(toggles['notificationPreferences.bookingClashes'], false)
  assert.equal('organizationId' in toggles, false)
  assert.equal('pushTokens' in toggles, false)
  assert.equal('pushTokenUpdatedAt' in toggles, false)
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('./notificationPreferences.ts', import.meta.url), 'utf8')
  )
  assert.match(source, /userNotificationPreferenceFieldPatch/)
  assert.match(source, /notificationPreferenceFieldPatch/)
  assert.equal(/patch\.organizationId|organizationId:\s*user/.test(source), false)
  assert.equal(source.includes('pushTokens'), false)
})

test('completion files round-trip as URL strings', () => {
  assert.deepEqual(
    completionFileUrls(['https://cdn.example/a.pdf', { name: 'old', url: 'https://cdn.example/b.pdf' }, { fileURL: 'https://cdn.example/c.pdf' }]),
    ['https://cdn.example/a.pdf', 'https://cdn.example/b.pdf', 'https://cdn.example/c.pdf']
  )
})
