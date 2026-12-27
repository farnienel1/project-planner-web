/** Rulebook 1.202.0 §11: when the website asks for colleagues' entries, and that joining asks for one's own. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { staffEntriesToAsk } from './staffEntriesLive'
import { useAuthStore } from '../stores/authStore'
import { useOperativeStore } from '../stores/operativeStore'
import { useOrgUserStore } from '../stores/siteAuditStore'
import { holdStaffHere } from './statusHere'

const ORG = '3f9d5b10-3333-4333-8333-e0e0e0e0e0e0'
const person = (id: string, permissions: object, more: object = {}) => ({ id, email: `${id}@site.test`, firstName: id, surname: 'Test', passwordSet: true, isActive: true, organizationId: ORG, permissions, ...more })
const ANN = person('ann', { adminAccess: true })
const ED = person('ed', { operativeMode: true })

function open(viewer: object, loaded: { people?: boolean; operatives?: boolean; managers?: boolean; emails?: boolean } = {}, rows: { operatives?: object[]; managers?: object[] } = {}) {
  useAuthStore.setState({ user: viewer, organization: { id: ORG, name: 'Test Ltd' } } as never)
  useOrgUserStore.setState({ users: [ANN, ED], rosterDocuments: [ANN, ED], rosterDocumentsOrgId: ORG, rosterServerOrgId: loaded.people === false ? null : ORG, rosterHiddenIds: [] } as never)
  useOperativeStore.setState({
    operatives: rows.operatives ?? [], managers: rows.managers ?? [], allManagerRows: rows.managers ?? [],
    operativesLoadedOrgId: loaded.operatives === false ? null : ORG, managersLoadedOrgId: loaded.managers === false ? 'another' : ORG,
  } as never)
  holdStaffHere({ organizationId: ORG, rows: [], users: [], emailClaims: loaded.emails === false ? null : {} })
  return staffEntriesToAsk()
}

test('a manager or an admin asks for everybody without an entry, an operative for nobody', () => {
  assert.deepEqual(open(ANN), { organizationId: ORG, userIds: ['ann', 'ed'] })
  assert.equal(open(ED), null)
  assert.deepEqual(open(ANN, {}, { managers: [{ id: 'm-1', email: 'ann@site.test', isActive: true }] })?.userIds, ['ed'])
})

test('nobody is asked for while a list has not loaded: everybody would seem to lack one', () => {
  for (const missing of ['people', 'operatives', 'managers', 'emails'] as const) assert.equal(open(ANN, { [missing]: false }), null, missing)
})

test('joining asks for the entry on both ways in, after the person may use the company', () => {
  const code = readFileSync(new URL('../invites/completeInviteSetup.ts', import.meta.url), 'utf8')
  assert.equal(code.split('await askForStaffEntries(record.organizationId)').length, 3)
  assert.ok(code.lastIndexOf('askForStaffEntries(record') > code.lastIndexOf('grantMfaSkip({'))
  assert.match(readFileSync(new URL('../../app/dashboard/layout.tsx', import.meta.url), 'utf8'), /useEffect\(\(\) => installStaffEntries\(\), \[\]\)/)
})
