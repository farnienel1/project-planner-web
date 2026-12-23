/**
 * Rulebook 1.158.0: what web stores for a new and an edited client, the "New Client Created" rows, the job type names it
 * recovers and a variation's job name, against what it did at 1.150.0. Every difference is written out here.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { EDIT_OF_MISSING_DOCUMENT_MESSAGE } from '../canonical/index.ts'
import { clientsRecord, editedElsewhereRecord, namesRecord } from './clientsGolden.fixtures.ts'

type Write = { op: string; path: string; data: Record<string, unknown> }
type Recorded = {
  creates: Record<string, { writes: Write[]; returned: unknown; listed: unknown }>
  edits: Record<string, { writes: Write[]; returned: Record<string, unknown> }>
  notices: Write[]
  names: { recovered: string[]; parents: string[] }
}

const before = JSON.parse(readFileSync(new URL('./clientsGolden.json', import.meta.url), 'utf8')) as Recorded
const SERVER_TIME = { _methodName: 'serverTimestamp' }
const METADATA = { updatedBy: 'u-actor', updatedFrom: 'web' }

test('web clients: every write as at 1.150.0 but for the differences listed', async (t) => {
  const now = await clientsRecord()

  await t.test('add: "last changed" is the server time, and the write says who and from where', () => {
    const expected = structuredClone(before.creates)
    for (const entry of Object.values(expected)) {
      for (const write of entry.writes) Object.assign(write.data, { updatedAt: SERVER_TIME, ...METADATA })
    }
    assert.deepEqual(now.creates, expected)
  })

  await t.test('edit: an emptied email is saved as \'\' (it was kept without a word)', () => {
    const expected = structuredClone(before.edits)
    // Nothing was written, so the row on screen keeps the time it was last changed.
    for (const name of ['nothing changed', 'only spaces added']) expected[name].returned.updatedAt = '2026-12-23T08:30:00.000Z'
    const emptied = expected['the email emptied']
    assert.deepEqual(emptied.writes, [])
    emptied.writes = [{ op: 'update', path: 'organizations/ORG-1/clients/C1', data: { email: '', updatedAt: SERVER_TIME, ...METADATA } }]
    delete emptied.returned.email
    assert.deepEqual(now.edits, expected)
  })

  await t.test('notice: fixed row ids, so the same notice again writes nothing more; the unread requiresPermission is left out', () => {
    const expected = structuredClone(before.notices)
    expected.forEach((write, index) => {
      write.path = `organizations/ORG-1/notifications/${['4CCD2E33-F341-4EA0-8C3F-AB736F9EC343', '679AFEAE-3A9F-4CCE-A459-1EFCB0240D1D'][index]}`
      write.data.requiresPermission = null
    })
    assert.deepEqual(now.notices, expected)
    assert.equal(now.writesAfterRetry, expected.length)
  })
})

test('web clients: an edit never undoes what somebody else saved while the form was open', async () => {
  const saved = await editedElsewhereRecord()
  const update = (fields: Record<string, unknown>) => [{ op: 'update', path: 'organizations/ORG-1/clients/C1', data: { ...fields, updatedAt: SERVER_TIME, ...METADATA } }]
  const shown = (name: string) => {
    const { name: clientName, email, phone, address } = saved[name].listed ?? {}
    return { name: clientName, email, phone, address }
  }
  const acme = { name: 'Acme Ltd', email: 'office@acme.test', phone: '020', address: '1 High St' }

  // Ann changed only the name: Ben's phone, email or address stays, stored and on her screen.
  assert.deepEqual(saved['a phone added, the name changed here'].writes, update({ name: 'Acme Group' }))
  assert.deepEqual(shown('a phone added, the name changed here'), { ...acme, name: 'Acme Group', phone: '0770' })
  assert.deepEqual(saved['an email added, the name changed here'].writes, update({ name: 'Acme Group' }))
  assert.deepEqual(shown('an email added, the name changed here'), { ...acme, name: 'Acme Group', email: 'ben@acme.test' })
  assert.deepEqual(saved['an address added, the name changed here'].writes, update({ name: 'Acme Group' }))
  assert.deepEqual(shown('an address added, the name changed here'), { ...acme, name: 'Acme Group', address: '2 Low Rd' })
  assert.deepEqual(saved['the name changed, the phone changed here'].writes, update({ phone: '021' }))
  assert.deepEqual(shown('the name changed, the phone changed here'), { ...acme, name: 'Acme Holdings', phone: '021' })
  assert.deepEqual(saved['the phone changed, nothing changed here'].writes, [])
  assert.deepEqual(shown('the phone changed, nothing changed here'), { ...acme, phone: '0770' })

  // A box Ann emptied herself is cleared, whatever it held by then.
  assert.deepEqual(saved['the phone changed, the phone emptied here'].writes, update({ phone: '' }))
  assert.deepEqual(shown('the phone changed, the phone emptied here'), { ...acme, phone: undefined })

  // A client deleted meanwhile is refused, never made again.
  assert.deepEqual(saved['the client deleted'], { writes: [], listed: null, error: EDIT_OF_MISSING_DOCUMENT_MESSAGE })
})

test('web job types and variations: the same names as at 1.150.0', () => {
  assert.deepEqual(namesRecord(), before.names)
})
