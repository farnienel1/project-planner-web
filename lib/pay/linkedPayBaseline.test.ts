import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkedAccountToSave, linkedPayBaseline } from './linkedPayBaseline.ts'
import type { User } from '../../types'

const sam = { id: 'sam', email: 'sam@example.com', firstName: 'Sam', organizationId: 'org-b', homeOrganizationId: 'org-a', payBasis: 'day', dayRate: 180, employmentType: 'paye' } as unknown as User

test('1.181.0 linkedPayBaseline: a person of another company is compared with the rate here, so the same amount is saved', async () => {
  const asked: unknown[] = []
  const none = await linkedPayBaseline(sam, 'org-b', async (id, options) => {
    asked.push([id, options])
    return { id: 'sam', firstName: 'Stored', organizationId: 'org-a', employmentType: 'self_employed' } as unknown as User
  })
  assert.deepEqual(asked, [['sam', { payEditor: true }]])
  assert.deepEqual([none.payBasis, none.dayRate, none.hourlyRate], [undefined, undefined, undefined])
  // Everything else is the roster's, so nothing but pay can look changed.
  assert.deepEqual([none.firstName, none.employmentType, none.organizationId], ['Sam', 'paye', 'org-b'])
  const own = await linkedPayBaseline(sam, 'org-b', async () => ({ ...sam, dayRate: undefined, payBasis: 'hourly', hourlyRate: 21 }) as unknown as User)
  assert.deepEqual([own.payBasis, own.dayRate, own.hourlyRate], ['hourly', undefined, 21])
  assert.equal(await linkedPayBaseline(sam, 'org-b', async () => null), sam)
})

test('1.181.0 linkedPayBaseline: anybody whose own company is this one, or unknown, is returned as they are and nothing is read', async () => {
  const never = async () => assert.fail('nothing is read')
  for (const person of [{ ...sam, homeOrganizationId: 'ORG-B' }, { ...sam, homeOrganizationId: undefined }, { ...sam, homeOrganizationId: undefined, organizationId: undefined }] as unknown as User[])
    assert.equal(await linkedPayBaseline(person, 'org-b', never), person)
})

test('1.181.0 linkedAccountToSave: the pay of an entry reaches the account only when it was changed, or when the account is linked now and has none', () => {
  // The account has 160, the entry 150 or nothing: opening and saving the entry leaves the account as it is.
  const account = { id: 'kim', email: 'kim@example.com', firstName: 'Kim', payBasis: 'day', dayRate: 160 } as unknown as User
  const day150 = { payBasis: 'day' as const, dayRate: 150, hourlyRate: undefined }
  const none = { payBasis: undefined, dayRate: undefined, hourlyRate: undefined }
  const untouched = { payChanged: false, emailBefore: 'Kim@example.com ' }
  assert.equal(linkedAccountToSave(account, day150, untouched), account)
  assert.equal(linkedAccountToSave(account, none, untouched), account)
  const hourly = { payBasis: 'hourly' as const, dayRate: undefined, hourlyRate: 21 }
  assert.deepEqual(linkedAccountToSave(account, hourly, { ...untouched, payChanged: true }), { ...account, ...hourly })
  // The entry's email is changed to this account's: a rate reaches an account without one, and never replaces another.
  const noRate = { ...account, payBasis: undefined, dayRate: undefined } as unknown as User
  for (const emailBefore of ['old@example.com', '', undefined]) {
    assert.deepEqual(linkedAccountToSave(noRate, day150, { payChanged: false, emailBefore }), { ...noRate, ...day150 })
    assert.equal(linkedAccountToSave(noRate, none, { payChanged: false, emailBefore }), noRate)
    assert.equal(linkedAccountToSave(account, day150, { payChanged: false, emailBefore }), account)
  }
  assert.equal(linkedAccountToSave(noRate, day150, untouched), noRate)
})
