import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setSecuritySwitchConfigForTests } from '../access/securitySwitches.ts'
import { payEditorRecord, personPayRecord } from '../pay/payProfileOverlay.ts'
import { payChangedElsewhereText, usersWithoutPayRate } from './payRateRequired.ts'
import type { User } from '../../types'

const privatePay = (organizationId?: string) => setSecuritySwitchConfigForTests({ privatePayOrganizationIds: organizationId ? [organizationId] : [] })
afterEach(() => privatePay())

/** Sam's own company is A, where he earns £250 a day; B is open. */
const sam = { id: 'sam', email: 'sam@x.test', firstName: 'Sam', isActive: true, organizationId: 'org-a', employmentType: 'self_employed', payBasis: 'day', dayRate: 250 } as unknown as User
const ben = { ...sam, id: 'ben', email: 'ben@x.test', firstName: 'Ben', organizationId: 'org-b', payBasis: undefined, dayRate: undefined } as unknown as User

test('1.184.0: a page of B says where the rate of a person of A is changed, but not when B keeps its own rates', () => {
  privatePay()
  assert.equal(payChangedElsewhereText(sam, 'org-b'), "Change this in Sam's own company.")
  for (const organizationId of ['org-a', undefined]) assert.equal(payChangedElsewhereText(sam, organizationId), null)
  privatePay('org-b')
  assert.equal(payChangedElsewhereText(sam, 'org-b'), null)
})

test("1.184.0: B's pay pages never hold the rate of A, with private pay on or off", async () => {
  const stored = { ...sam } as unknown as Record<string, unknown>
  for (const on of [undefined, 'org-b']) {
    privatePay(on)
    assert.equal(personPayRecord('org-b', stored, null).dayRate, undefined)
    assert.equal((await payEditorRecord('org-b', 'sam', stored, async () => null)).dayRate, undefined)
    assert.equal(personPayRecord('org-a', stored, null).dayRate, 250)
  }
})

test("1.184.0: the missing pay rate notice counts B's own rates only", () => {
  privatePay()
  assert.deepEqual(usersWithoutPayRate([sam, ben], 'org-b').map((user) => user.id), ['ben'])
  privatePay('org-b')
  assert.deepEqual(usersWithoutPayRate([sam, ben], 'org-b').map((user) => user.id), ['sam', 'ben'])
})

test('1.184.0: Edit user and the person page show the sentence in place of the rate, and Manage users asks for this company', () => {
  const source = (path: string) => readFileSync(new URL(`../../components/users/${path}.tsx`, import.meta.url), 'utf8')
  assert.match(source('EditUserProfile'), /payChangedElsewhere \? [\s\S]{0,400}<PayBasisFields/)
  assert.match(source('UserProfileSummary'), /payChangedElsewhere \? <SummaryRow label="Pay rate"/)
  assert.match(source('ManageUsersScreen'), /usersWithoutPayRate\(users, organization\?\.id\)/)
})
