/** What the website writes for a wholesaler's contacts and a sub contractor's operatives (P290, P107). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { parseSubcontractorDocument, parseWholesalerDocument, subcontractorWriteFields, wholesalerWriteFields } from '../canonical/index.ts'
import type { Subcontractor, Wholesaler } from '../../types/index.ts'
import { subcontractorPayload } from './subcontractorStore.ts'
import { wholesalerPayload } from './wholesalerStore.ts'

const at = (ms: number) => Timestamp.fromMillis(ms)
const NOW = '2026-12-22T09:00:00.000Z'
const created = new Date(1000)

const stored = {
  name: 'City',
  createdAt: at(1000),
  contacts: [
    { name: 'Sam', email: 'sam@x.test', createdAt: at(5000), vip: true, seen: at(7000) },
    { id: 'K2', name: 'Al', email: 'al@x.test', phone: '07', notes: 'ask first' },
  ],
}
/** The wholesaler as the page holds it: only the fields the reader knows. */
const onScreen = (): Wholesaler => ({
  id: 'W1',
  name: 'City',
  contacts: parseWholesalerDocument('W1', stored)!.contacts.map((row) => ({ id: row.id, name: row.name, email: row.email, isPrimary: row.isPrimary, createdAt: new Date(row.createdAtMs ?? 1000), ...(row.phone ? { phone: row.phone } : {}) })),
  createdAt: created,
  updatedAt: created,
})

test('P290: saving a wholesaler keeps every contact’s created time and the fields the website does not know', () => {
  const next = onScreen()
  next.contacts[0].phone = '0113'
  const write = wholesalerWriteFields(stored, wholesalerPayload(next, stored, NOW, onScreen()))
  assert.deepEqual(write.set, {
    contacts: [
      { name: 'Sam', email: 'sam@x.test', createdAt: at(5000), vip: true, seen: at(7000), id: next.contacts[0].id, isPrimary: true, phone: '0113' },
      { id: 'K2', name: 'Al', email: 'al@x.test', phone: '07', notes: 'ask first', createdAt: at(1000), isPrimary: false },
    ],
    primaryContactId: next.contacts[0].id,
  })
  assert.deepEqual(write.remove, [])
})

test('P290: the stored wholesaler is the copy the save reads, with no other read, and the editor passes the one it opened', () => {
  const save = readFileSync(new URL('./wholesalerStore.ts', import.meta.url), 'utf8').split('saveWholesaler: async')[1]
  assert.match(save, /wholesalerWriteFields\(before, wholesalerPayload\(next, before, nowIso, opened\)\)/)
  assert.match(save, /await savePartialDocument\(doc\(db, 'organizations', organizationId, 'wholesalers', id\), payload, writeFields, \{/)
  assert.doesNotMatch(save, /getDoc/)
  const screen = readFileSync(new URL('../../components/wholesalers/WholesalersScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /saveWholesaler\(organization\.id, next, editor\)/)
  // A new wholesaler has nothing stored.
  const fresh = wholesalerPayload({ ...onScreen(), contacts: [{ id: 'N', name: 'Al', email: 'al@x.test', isPrimary: true, createdAt: new Date() }] }, null, NOW, null)
  assert.deepEqual(fresh.contacts, [{ id: 'N', name: 'Al', email: 'al@x.test', isPrimary: true, createdAt: at(Date.parse(NOW)) }])
})

const firmStored = {
  name: 'Steele',
  subcontractorType: 'Roofing',
  createdAt: at(1000),
  contacts: [{ id: 'C1', name: 'Sam Lee', email: '', contactNumber: '1', position: 'Finance', tradeType: null, createdAt: new Timestamp(5, 123456000), fax: '9' }],
}
const openedFirm = (): Subcontractor => {
  const read = parseSubcontractorDocument('F1', firmStored)!
  return { id: 'F1', name: read.name, subcontractorType: read.subcontractorType, contacts: read.contacts.map((row) => ({ id: row.id, name: row.name, email: row.email, contactNumber: row.contactNumber, position: row.position, createdAt: new Date(row.createdAtMs!) })), createdAt: created, updatedAt: new Date(NOW) }
}

test('P107: an operative added on another device stays when this device saves the firm or another operative', () => {
  const before = { ...firmStored, contacts: [...firmStored.contacts, { id: 'C2', name: 'Al New', email: 'al@x.test' }] }
  const opened = openedFirm()
  const write = (firm: Subcontractor) => subcontractorWriteFields(before, subcontractorPayload(firm, { storedContacts: before.contacts, opened }))
  assert.deepEqual(Object.keys(write({ ...opened, name: 'Steele Ltd' }).set).sort(), ['name', 'updatedAt'], 'a new name leaves the operatives alone')
  const added = { id: 'C3', name: 'Cy Added', email: '', contactNumber: '', position: 'Installer', createdAt: new Date(9000) }
  assert.deepEqual(write({ ...opened, contacts: [...opened.contacts, added] }).set.contacts, [...before.contacts, { id: 'C3', name: 'Cy Added', email: '', contactNumber: '', position: 'Installer', tradeType: null, createdAt: at(9000) }])
})

test('P107: a new firm is written as the editor gives it, and both editors pass the firm they opened', () => {
  assert.deepEqual(subcontractorPayload(openedFirm()).contacts, [{ id: 'C1', name: 'Sam Lee', email: '', contactNumber: '1', position: 'Finance', tradeType: null, createdAt: at(5123) }])
  const screen = readFileSync(new URL('../../components/subcontractors/SubcontractorsScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /saveSubcontractor\(organization\.id, next, editor\)/)
  assert.match(screen, /contacts: subcontractorContactsWith\(firm\.contacts, contact\), updatedAt: new Date\(\) \}, firm\)/)
  const save = readFileSync(new URL('./subcontractorStore.ts', import.meta.url), 'utf8').split('saveSubcontractor: async')[1]
  assert.match(save, /before \? subcontractorPayload\(firm, \{ storedContacts: before\.contacts, opened \}\) : payload/)
})
