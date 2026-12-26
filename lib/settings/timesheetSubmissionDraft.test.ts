import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createDefaultOrgSetupSettings, orgSetupSettingsToFirestoreFields } from '../orgSetup/orgSetupSettings.ts'
import { paymentRunSettingsAfterModeChange } from '../canonical/index.ts'
import type { OrgInvoicingSettings } from '../canonical/organizationSettings.ts'
import { DEFAULT_INVOICING } from './organizationSettings.ts'
import {
  previewTimesheetSubmissionCopy,
  resetTimesheetSubmissionAt,
  withRecurringPaymentDay,
  withPaymentDateAt,
  withTimesheetSubmissionAt,
} from './timesheetSubmissionDraft.ts'

test('setting a payment date fills deadline and notify-at from the rulebook', () => {
  const next = withPaymentDateAt(DEFAULT_INVOICING, 0, 20)
  assert.equal(next.paymentDates?.[0], '20')
  assert.equal(next.timesheetSubmission?.[0].notifyDay, 17)
  assert.equal(next.timesheetSubmission?.[0].timesheetDeadlineDay, 19)
  assert.equal(next.timesheetSubmission?.[0].notifyCustomised, false)
})

test('a customised row is not overwritten when the payment day changes', () => {
  const started = {
    ...DEFAULT_INVOICING,
    paymentDates: ['20', '5'],
    timesheetSubmission: withPaymentDateAt(DEFAULT_INVOICING, 0, 20).timesheetSubmission ?? [],
  }
  const customised = {
    ...started,
    timesheetSubmission: withTimesheetSubmissionAt(started, 0, { notifyDay: 10 }),
  }
  const moved = withPaymentDateAt(customised, 0, 5)
  assert.equal(moved.timesheetSubmission?.[0].notifyDay, 10)
  assert.equal(moved.timesheetSubmission?.[0].notifyCustomised, true)
  const reset = resetTimesheetSubmissionAt({ ...customised, paymentDates: ['5', '5'] }, 0)
  assert.equal(reset[0].notifyDay, 2)
  assert.equal(reset[0].notifyCustomised, false)
})

test('preview copy comes from the deadline picker and payment day', () => {
  const draft = {
    ...DEFAULT_INVOICING,
    paymentDates: ['20', '5'],
    timesheetSubmission: withPaymentDateAt(DEFAULT_INVOICING, 0, 20).timesheetSubmission ?? [],
  }
  assert.equal(
    previewTimesheetSubmissionCopy(draft, 0),
    'Timesheets need to be submitted by close of play on the 19th for payment on the 20th.'
  )
})

test('54: changing the reminder of a set period keeps the second run\'s reminder, and setup saves only what it shows', () => {
  const ranges: OrgInvoicingSettings = { ...DEFAULT_INVOICING, paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates', paymentDates: ['5', '20'], timesheetSubmission: [] }
  const typed = { ...ranges, timesheetSubmission: withTimesheetSubmissionAt(ranges, 1, { notifyDay: 17, notifyHour: 9 }) }
  const weekly = paymentRunSettingsAfterModeChange(typed, 'recurring_timeframe').draft
  for (const change of [withRecurringPaymentDay(weekly, 'thursday'), { timesheetSubmission: withTimesheetSubmissionAt(weekly, 0, { notifyHour: 7 }) }, { timesheetSubmission: resetTimesheetSubmissionAt(weekly, 0) }]) {
    const back = paymentRunSettingsAfterModeChange({ ...weekly, ...change }, 'date_ranges').saved
    assert.deepEqual([back.timesheetSubmission[1].notifyDay, back.timesheetSubmission[1].notifyHour, back.paymentDates], [17, 9, ['5', '20']])
  }
  const setup = createDefaultOrgSetupSettings()
  setup.features.invoicing = { ...weekly, paymentDateMode: 'specific_dates' }
  const written = orgSetupSettingsToFirestoreFields(setup, 'ME').invoicing as { paymentDates: number[]; timesheetSubmission: unknown[] }
  assert.deepEqual([written.paymentDates, written.timesheetSubmission.length], [[5], 1])
})

test('54: the first set-up keeps the date ranges typed when the type is switched and switched back', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  for (const page of ['../../components/setup/PaymentRunsSetupSection.tsx', '../../components/settings/panels/PaymentRunsPanel.tsx']) {
    assert.match(read(page), /const setPaymentRunMode = usePaymentRunMode\(/)
  }
  assert.doesNotMatch(read('./usePaymentRunMode.ts'), /DEFAULT_PAYMENT_RUN_DATE_RANGES/)
})
