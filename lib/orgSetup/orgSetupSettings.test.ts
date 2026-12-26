import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOGO_MAX_BYTES, validateLogoFile } from './orgSetupSettings.ts'

test('logo cap matches storage.rules 5MB image-or-PDF write', () => {
  assert.equal(LOGO_MAX_BYTES, 5 * 1024 * 1024)
  assert.equal(validateLogoFile({ name: 'mark.png', type: 'image/png', size: 1024 }), null)
  assert.equal(validateLogoFile({ name: 'mark.pdf', type: 'application/pdf', size: 1024 }), null)
  assert.equal(
    validateLogoFile({ name: 'mark.png', type: 'image/png', size: LOGO_MAX_BYTES }),
    null
  )
  assert.equal(
    validateLogoFile({ name: 'mark.png', type: 'image/png', size: LOGO_MAX_BYTES + 1 }),
    'This file is too large. Use a photo (JPEG, PNG, HEIC or WebP) or a PDF, up to 5 MB.'
  )
  assert.equal(
    validateLogoFile({ name: 'notes.txt', type: 'text/plain', size: 1024 }),
    'This type of file cannot be uploaded. Use a photo (JPEG, PNG, HEIC or WebP) or a PDF, up to 5 MB.'
  )
})

test('1.23.1 guided setup working hours run validatePayrollTimePolicy, weekend breaks included', async () => {
  const { createDefaultFeaturesSetup, orgSetupWorkingHoursError } = await import('./orgSetupSettings.ts')
  const features = createDefaultFeaturesSetup()
  assert.equal(orgSetupWorkingHoursError(features), null)
  const withSaturday = (saturday: Record<string, unknown>) => ({
    payrollTimePolicy: { ...features.payrollTimePolicy, saturday: { ...features.payrollTimePolicy.saturday, ...saturday } },
  })
  assert.equal(orgSetupWorkingHoursError(withSaturday({ breakPaid: false, breakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30' })), null)
  assert.match(String(orgSetupWorkingHoursError(withSaturday({ breakMinutes: 150 }))), /Saturday break length/)
  assert.ok(orgSetupWorkingHoursError(withSaturday({ breakMinutes: 40 })))
  assert.ok(orgSetupWorkingHoursError(withSaturday({ breakWindowStart: '12:30', breakWindowEnd: '12:00' })))
  assert.ok(orgSetupWorkingHoursError(withSaturday({ breakWindowStart: '12:10', breakWindowEnd: '12:40' })))
})

test('point 136: the guided setup refuses 0 days of leave a year, and more than 365, as Settings does', async () => {
  const { createDefaultFeaturesSetup, orgSetupLeaveDaysError } = await import('./orgSetupSettings.ts')
  const { LEAVE_DAYS_PER_YEAR_MESSAGE } = await import('../canonical/annualLeaveBalance.ts')
  const features = createDefaultFeaturesSetup()
  const days = (daysPerYear: number) => orgSetupLeaveDaysError({ annualLeaveDefaults: { ...features.annualLeaveDefaults, daysPerYear } })
  assert.deepEqual([orgSetupLeaveDaysError(features), days(27.5), days(365)], [null, null, null])
  assert.deepEqual([days(0), days(366)], [LEAVE_DAYS_PER_YEAR_MESSAGE, LEAVE_DAYS_PER_YEAR_MESSAGE])
})
