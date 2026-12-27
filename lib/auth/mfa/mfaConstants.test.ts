import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ACCOUNT_DELETE_SETTINGS_PATH, BILLING_SETTINGS_PATH, mfaGateMatches, mfaStartResult, mfaVerifyHref, postSignOutHref, safePostMfaPath } from './mfaConstants.ts'

test('honours developer vs organisation destinations and rejects open redirects', () => {
  assert.equal(safePostMfaPath('/developer', '/dashboard'), '/developer')
  assert.equal(safePostMfaPath('/developer/account?first=1', '/dashboard'), '/developer')
  assert.equal(safePostMfaPath('/dashboard/change-organisation', '/dashboard'), '/dashboard/change-organisation')
  assert.equal(safePostMfaPath('/dashboard/timesheets', '/developer'), '/dashboard')
  assert.equal(safePostMfaPath('https://evil.example', '/developer'), '/developer')
  assert.equal(safePostMfaPath('', '/developer'), '/developer')
  assert.equal(safePostMfaPath('', '/dashboard'), '/dashboard')
})

test('the payment email lands on Billing, and only that exact address does', () => {
  assert.equal(safePostMfaPath(BILLING_SETTINGS_PATH), '/dashboard/settings/billing')
  assert.equal(mfaVerifyHref(BILLING_SETTINGS_PATH), '/auth/mfa?next=%2Fdashboard%2Fsettings%2Fbilling')
  for (const other of ['/dashboard/settings/billing?x=1', '/dashboard/settings/billing/more', 'https://evil.example/dashboard/settings/billing', '//evil.example/dashboard/settings/billing']) {
    assert.equal(safePostMfaPath(other), '/dashboard', other)
  }
})

test('the account-deletion link lands on its Settings row, and only that exact address does', () => {
  assert.equal(ACCOUNT_DELETE_SETTINGS_PATH, '/dashboard/settings#delete-account')
  assert.equal(safePostMfaPath(ACCOUNT_DELETE_SETTINGS_PATH), ACCOUNT_DELETE_SETTINGS_PATH)
  assert.equal(mfaVerifyHref(ACCOUNT_DELETE_SETTINGS_PATH), '/auth/mfa?next=%2Fdashboard%2Fsettings%23delete-account')
  for (const other of [
    '/dashboard/settings',
    '/dashboard/settings#other',
    '/dashboard/settings?x=1#delete-account',
    'https://evil.example/dashboard/settings#delete-account',
    '//evil.example/dashboard/settings#delete-account',
    '/\\evil.example#delete-account',
  ]) {
    assert.equal(safePostMfaPath(other), '/dashboard', other)
  }
})

test('verification gate does not match a missing uid (avoids login \u2194 MFA bounce)', () => {
  assert.equal(mfaGateMatches('uid-1', 'uid-1'), true)
  assert.equal(mfaGateMatches('uid-1', 'uid-2'), false)
  assert.equal(mfaGateMatches('uid-1', ''), false)
  assert.equal(mfaGateMatches('uid-1', null), false)
  assert.equal(mfaGateMatches('', 'uid-1'), false)
  assert.equal(mfaGateMatches(null, null), false)
})

test('developer login next is not rewritten to the organisation dashboard', () => {
  assert.equal(mfaVerifyHref('/developer'), '/auth/mfa?next=%2Fdeveloper')
  assert.equal(mfaVerifyHref('/dashboard/change-organisation'), '/auth/mfa?next=%2Fdashboard%2Fchange-organisation')
  assert.equal(mfaVerifyHref('/dashboard'), '/auth/mfa?next=%2Fdashboard')
  assert.equal(postSignOutHref('/developer'), '/developer-login')
  assert.equal(postSignOutHref('/developer/organisations'), '/developer-login')
  assert.equal(postSignOutHref('/dashboard'), '/login')
})

test('a rate-limited start is an error, never "code sent"', () => {
  assert.throws(
    () => mfaStartResult(429, { error: 'Too many requests. Please try again shortly.', retryAfterSec: 412 }),
    (error: Error & { retryAfterSec?: number }) => error.retryAfterSec === 412 && /no new code was sent/.test(error.message)
  )
  assert.throws(() => mfaStartResult(502, { error: 'Resend down' }), /Resend down/)
  assert.deepEqual(mfaStartResult(200, { required: true, sent: true, retryAfterSec: 5 }), {
    required: true,
    skipped: false,
    sent: true,
    retryAfterSec: 5,
  })
  assert.equal(mfaStartResult(200, { required: false, skipped: true }).required, false)
})
