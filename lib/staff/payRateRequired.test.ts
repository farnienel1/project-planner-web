import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { setSecuritySwitchConfigForTests } from '../access/securitySwitches.ts'
import { payEditorRecord, personPayRecord } from '../pay/payProfileOverlay.ts'
import { usersWithoutPayRate } from './payRateRequired.ts'
import type { User } from '../../types'

const privatePay = (organizationId?: string) => setSecuritySwitchConfigForTests({ privatePayOrganizationIds: organizationId ? [organizationId] : [] })
afterEach(() => privatePay())

/** Sam's own company is A, where he earns £250 a day; B is open. */
const sam = { id: 'sam', email: 'sam@x.test', firstName: 'Sam', isActive: true, organizationId: 'org-a', employmentType: 'self_employed', payBasis: 'day', dayRate: 250 } as unknown as User
const ben = { ...sam, id: 'ben', email: 'ben@x.test', firstName: 'Ben', organizationId: 'org-b', payBasis: undefined, dayRate: undefined } as unknown as User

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
  assert.deepEqual(usersWithoutPayRate([sam, ben], 'org-b').map((user) => user.id), ['sam', 'ben'])
  assert.deepEqual(usersWithoutPayRate([sam, ben], 'org-a').map((user) => user.id), ['ben'])
  privatePay('org-b')
  assert.deepEqual(usersWithoutPayRate([sam, ben], 'org-b').map((user) => user.id), ['sam', 'ben'])
})
