/** Saving a wholesaler never leaves out a contact somebody typed without saying so. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Wholesaler, WholesalerContact } from '../../types/index.ts'
import { wholesalerPayload } from '../stores/wholesalerStore.ts'
import { wholesalerContactRefusal } from './contactRefusal.ts'

const at = new Date('2026-12-01T09:00:00Z')
const contact = (id: string, name: string, email: string, phone?: string): WholesalerContact => ({ id, name, email, isPrimary: id === 'C1', createdAt: at, ...(phone ? { phone } : {}) })
const firm = (contacts: WholesalerContact[], name = 'City Electrical'): Wholesaler => ({ id: 'W1', name, primaryContactId: 'C1', contacts, createdAt: at, updatedAt: at })
const ann = contact('C1', 'Ann', 'ann@x.test')
const opened = firm([ann])

test('a contact with a name and no email, or the other way round, is named', () => {
  const refusal = (...added: WholesalerContact[]) => wholesalerContactRefusal(firm([ann, ...added]), opened)
  assert.equal(refusal(contact('C2', ' Joe ', ' ')), 'Add an email for Joe, or remove that contact.')
  assert.equal(refusal(contact('C2', '', 'joe@x.test')), 'Add a name for joe@x.test, or remove that contact.')
  assert.equal(refusal(contact('C2', '', '', '07700 900123')), 'Add a name and an email for 07700 900123, or remove that contact.')
  assert.equal(refusal(contact('C2', 'Bob', 'bob@x.test'), contact('C3', 'Joe', '')), 'Add an email for Joe, or remove that contact.')
})

test('clearing the email of a whole contact is refused, not taken as removing the contact', () => {
  const two = firm([ann, contact('C2', 'Joe', 'joe@x.test')])
  assert.equal(wholesalerContactRefusal(firm([ann, contact('C2', 'Joe', '')]), two), 'Add an email for Joe, or remove that contact.')
  assert.equal(wholesalerContactRefusal(firm([ann]), two), null, 'the Remove button still removes')
})

test('a wholly empty contact is ignored, and a whole one saves', () => {
  assert.equal(wholesalerContactRefusal(firm([ann, contact('C2', ' ', '')]), opened), null)
  assert.equal(wholesalerContactRefusal(firm([ann, contact('C2', 'Joe', 'joe@x.test')]), opened), null)
})

test('a contact stored without an email from before still saves', () => {
  const before = firm([ann, contact('C2', 'Joe', '')])
  assert.equal(wholesalerContactRefusal(firm([ann, contact('C2', 'Joseph', '')]), before), null)
})

test('a new wholesaler: its own first contact is not a stored one', () => {
  const blank = firm([contact('C1', '', '')], '')
  assert.equal(wholesalerContactRefusal(firm([contact('C1', 'Joe', '')]), blank), 'Add an email for Joe.', 'nothing to remove: it is the only one')
  assert.equal(wholesalerContactRefusal(firm([contact('C1', 'Joe', ''), contact('C2', 'Bob', 'bob@x.test')]), blank), 'Add an email for Joe, or remove that contact.')
  assert.equal(wholesalerContactRefusal(firm([ann]), blank), null)
})

test('whatever is not refused is written, and whatever is refused would have been left out', () => {
  const others = [contact('C2', 'Joe', ''), contact('C2', '', 'joe@x.test'), contact('C2', 'Joe', 'joe@x.test'), contact('C2', '', '', '07700')]
  for (const before of [opened, firm([ann, others[0]]), firm([ann, others[2]])]) {
    for (const other of others) {
      const draft = firm([ann, other])
      const written = wholesalerPayload(draft, { contacts: before.contacts }, at.toISOString(), before).contacts as Array<{ id: string }>
      const kept = written.some((row) => row.id === 'C2')
      assert.equal(wholesalerContactRefusal(draft, before) === null, kept, JSON.stringify([before.contacts, other]))
    }
  }
})

test('the editor asks before it saves, and shows the answer above its button', () => {
  const screen = readFileSync(new URL('../../components/wholesalers/WholesalersScreen.tsx', import.meta.url), 'utf8')
  const submit = screen.split('const submit = async')[1].split('return (')[0]
  assert.match(submit, /const contactRefused = wholesalerContactRefusal\(draft, value\)\s+if \(contactRefused\) \{\s+setRefused\(contactRefused\)\s+return\s+\}[^]*await onSave\(/)
  assert.match(screen, /error=\{refused\}/)
})
