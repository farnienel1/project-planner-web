/**
 * §19, §20: a page that stays open follows the live company document: it locks when the subscription lapses or the company
 * is deleted, and opens again when it is renewed or restored, without a reload. Web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { organizationDeletionState, subscriptionAccess } from '../canonical/index.ts'
import type { Organization } from '../../types/index.ts'
import { loadWithFakeFirestore } from '../testing/firestoreFake.ts'

const { withAccessOf } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')

const opened = { id: 'org-1', name: 'Firm', members: {}, settings: {}, billing: undefined, deletion: null, createdAt: new Date(0), updatedAt: new Date(0) } as Organization
const access = (organization: Organization) =>
  organizationDeletionState({ deletion: organization.deletion ?? null }).state !== 'active'
    ? 'deleted'
    : subscriptionAccess({ billing: organization.billing, viewerIsAdmin: false, viewerIsPlatformOwner: false })

test('the open company locks and opens again with its live document', () => {
  assert.equal(access(opened), 'open')
  const active = withAccessOf(opened, { name: 'Firm', billing: { status: 'active' } })
  const lapsed = withAccessOf(active, { billing: { status: 'canceled' } })
  assert.equal(access(lapsed), 'blocked')
  assert.equal(access(withAccessOf(lapsed, { billing: { status: 'active' } })), 'open', 'renewed')
  const deleted = withAccessOf(active, { billing: { status: 'active' }, deletion: { status: 'scheduled', eraseAfter: '2027-01-20T00:00:00Z' } })
  assert.equal(access(deleted), 'deleted')
  assert.equal(access(withAccessOf(deleted, { billing: { status: 'active' } })), 'open', 'restored')
  assert.equal(lapsed.name, 'Firm', 'nothing else of the open company changes')
})

test('any other change of the company leaves the open page as it is', () => {
  const active = withAccessOf(opened, { billing: { status: 'active', lastPaymentAt: '2026-12-01T00:00:00Z' } })
  assert.equal(withAccessOf(active, { name: 'New name', billing: { status: 'active', lastPaymentAt: '2026-12-01T00:00:00Z' } }), active)
  assert.equal(withAccessOf(opened, { name: 'New name' }), opened)
})

test('every page behind the sign-in listens, the locked screens too, and only the server’s answer counts', () => {
  const layout = readFileSync(new URL('../../app/dashboard/layout.tsx', import.meta.url), 'utf8')
  const gate = layout.slice(layout.indexOf('function CompanyGate'))
  assert.ok(gate.indexOf('useOrganizationDocument()') < gate.indexOf('<OrganizationDeletedScreen />'))
  assert.match(gate, /<SubscriptionLapsedScreen admin/)
  const source = readFileSync(new URL('./organizationDocumentStore.ts', import.meta.url), 'utf8')
  assert.match(source, /data && !snap\.metadata\.fromCache/)
  assert.match(source, /unsubscribe = keepListening\(\(heard, failed\) => onSnapshot\([\s\S]*heard\(\)[\s\S]*error: plainErrorMessage\(error, 'Could not load the organisation'\) \}\)\s*failed\(\)/, 'a failed read is asked again')
})
