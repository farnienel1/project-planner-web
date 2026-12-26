/** Rulebook §11: Data health names whoever this company keeps its own details of, through web's own people list. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, signInAs } from '../testing/firestoreFake.ts'

const { useOrgUserStore } = loadWithFakeFirestore<typeof import('../stores/siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { peopleOfAnotherCompany, peopleOfAnotherCompanyText } = loadWithFakeFirestore<typeof import('./peopleOfAnotherCompany.ts')>('../dataHealth/peopleOfAnotherCompany.ts')

const account = (id: string, over: Record<string, unknown> = {}) => ({ email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'operative', passwordSet: true, isActive: true, ...over })

test('whose account names another company, active or not; nobody of this one, of none, or deleted', async () => {
  signInAs('ann')
  resetFirestore({
    'organizations/org-b': { creatorUserId: 'ann', members: { ann: 'admin', kim: 'operative', sam: 'operative', bea: 'manager', noor: 'operative', gone: 'operative' } },
    'users/ann': account('ann', { organizationId: 'org-b', role: 'admin' }),
    'users/kim': account('kim', { organizationId: 'ORG-B' }),
    'users/sam': account('sam', { organizationId: 'org-a' }),
    'users/bea': account('bea', { organizationId: 'org-a', isActive: false }),
    'users/noor': account('noor'),
    'users/gone': account('gone', { organizationId: 'org-a', email: '', firstName: 'Deleted', surname: 'user' }),
  })
  await useOrgUserStore.getState().loadUsers('org-b')
  assert.deepEqual(peopleOfAnotherCompany('org-b', useOrgUserStore.getState().users).map((user) => user.id).sort(), ['bea', 'sam'])
  assert.match(peopleOfAnotherCompanyText(1), /^1 person here has another company/)
  assert.match(peopleOfAnotherCompanyText(2), /^2 people here have another company/)
})
