/** When the dashboard finishes what was typed at sign-up: once a page load, for the open company only. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { guidedSetupToFinish, installUnfinishedGuidedSetup } from './unfinishedGuidedSetup'
import { useAuthStore } from '../stores/authStore'
import { useOrganizationDocumentStore } from '../stores/organizationDocumentStore'

const admin = { id: 'ann', email: 'ann@site.test', permissions: { adminAccess: true } }
const waiting = { createdAt: new Date('2027-01-04T09:00:00Z'), creatorUserId: 'ann', subscription: { status: 'trialing' }, guidedSetupDraft: { project: {} } }

function open(organizationId: string, data: object | null, user: object = admin, documentOf = organizationId) {
  useAuthStore.setState({ user, firebaseUser: { uid: 'ann' }, organization: { id: organizationId, name: 'Test Ltd' } } as never)
  useOrganizationDocumentStore.setState({ organizationId: documentOf, data, loaded: true, error: null } as never)
  return guidedSetupToFinish()
}

test('an admin finishes answers that still wait; nobody else, and nothing that is done, unpaid or of another company', () => {
  assert.deepEqual(open('ORG-1', waiting), { organizationId: 'ORG-1', adminUserId: 'ann' })
  // The page after payment never ran: only Stripe's own answer says it is paid for.
  assert.ok(open('ORG-1', { ...waiting, subscription: { status: 'pending' }, billing: { status: 'trialing' } }))
  assert.equal(open('ORG-1', { ...waiting, subscription: { status: 'pending' } }), null, 'the set-up is still open')
  assert.equal(open('ORG-1', { ...waiting, guidedSetupPersistedAt: {} }), null)
  assert.equal(open('ORG-1', { ...waiting, guidedSetupDraft: null }), null)
  assert.equal(open('ORG-1', null), null)
  assert.equal(open('ORG-1', { ...waiting, createdAt: new Date('2026-11-20T09:00:00Z') }), null, 'a company from before the repair keeps what it has')
  assert.equal(open('ORG-1', waiting, { ...admin, permissions: { manager: true } }), null)
  assert.equal(open('ORG-1', waiting, admin, 'ORG-2'), null, 'the document of the company before a switch')
})

test('tried once a page load for each company, and a failure stays quiet', async () => {
  const calls: string[][] = []
  const warn = console.warn
  console.warn = () => {}
  open('ORG-1', null)
  const stop = installUnfinishedGuidedSetup(async (...asked) => {
    calls.push(asked)
    throw new Error('no connection')
  })
  try {
    assert.deepEqual(calls, [])
    open('ORG-1', waiting)
    open('ORG-1', { ...waiting })
    open('ORG-2', waiting)
    await new Promise((done) => setImmediate(done))
    assert.deepEqual(calls, [['ORG-1', 'ann'], ['ORG-2', 'ann']])
  } finally {
    stop()
    console.warn = warn
  }
  open('ORG-3', waiting)
  assert.equal(calls.length, 2, 'not after the page is left')
})

test('it is asked for inside the gates, and drops a company that is no longer the open one', () => {
  const layout = readFileSync(new URL('../../app/dashboard/layout.tsx', import.meta.url), 'utf8')
  assert.ok(layout.indexOf('<UnfinishedGuidedSetup />') > layout.indexOf("if (access === 'adminBillingOnly')"))
  const code = readFileSync(new URL('./unfinishedGuidedSetup.ts', import.meta.url), 'utf8')
  assert.match(code, /if \(!organizationContextStillCurrent\(organizationId, captured\)\) return\s+await persistGuidedSetupDraftIfNeeded\(/)
})
