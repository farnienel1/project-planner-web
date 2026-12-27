/** Rulebook 1.202.0 §11: when the website asks for colleagues' entries, and that joining asks for one's own. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { installStaffEntries, staffEntriesToAsk } from './staffEntriesLive'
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

test('somebody whose entry is on the email this company gave them is not asked for', () => {
  open(ANN)
  const kay = person('kay', { operativeMode: true }, { email: 'kay@home.test' })
  useOrgUserStore.setState({ users: [ANN, ED, kay], rosterDocuments: [ANN, ED, kay] } as never)
  useOperativeStore.setState({ operatives: [{ id: 'op-1', email: 'kay@here.test', isActive: true }] } as never)
  assert.deepEqual(staffEntriesToAsk()?.userIds, ['ann', 'ed', 'kay'])
  holdStaffHere({ organizationId: ORG, rows: [], users: [], emailClaims: { 'kay@here.test': 'kay' } })
  assert.deepEqual(staffEntriesToAsk()?.userIds, ['ann', 'ed'])
})

test('more people than fit in one request are asked for one request after the other, each once; then nobody', async () => {
  const requests: string[][] = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    requests.push((JSON.parse(String(init.body)) as { userIds: string[] }).userIds)
    return new Response('{"ok":true}', { status: requests.length === 2 ? 502 : 200 })
  }) as typeof fetch
  const previousWarn = console.warn
  console.warn = () => {}
  mock.timers.enable({ apis: ['setTimeout'] })
  const wait = async () => {
    mock.timers.tick(2_000)
    for (let turn = 0; turn < 20; turn += 1) await new Promise((done) => setImmediate(done))
  }
  let stop = () => {}
  try {
    open(ANN)
    const crew = Array.from({ length: 58 }, (_, index) => person(`crew-${index}`, { operativeMode: true }))
    useOrgUserStore.setState({ users: [ANN, ED, ...crew], rosterDocuments: [ANN, ED, ...crew] } as never)
    stop = installStaffEntries()
    for (let look = 0; look < 6; look += 1) await wait()
    assert.deepEqual(requests.map((ids) => ids.length), [25, 25, 10])
    assert.equal(new Set(requests.flat()).size, 60)
    // Somebody who joins later is still asked for.
    const late = person('late', { operativeMode: true })
    useOrgUserStore.setState({ users: [ANN, ED, ...crew, late], rosterDocuments: [ANN, ED, ...crew, late] } as never)
    for (let look = 0; look < 3; look += 1) await wait()
    assert.deepEqual(requests.slice(3), [['late']])
  } finally {
    stop()
    mock.timers.reset()
    globalThis.fetch = previousFetch
    console.warn = previousWarn
  }
})
