import assert from 'node:assert/strict'
import test from 'node:test'
import { personIdentityWrites, type PersonIdentityInput } from './personIdentity'

const sam = { firstName: 'Sam', surname: 'Lee', email: 'site@x.test', mobileNumber: '' }
const input = (over: Partial<PersonIdentityInput>): PersonIdentityInput => ({
  organizationId: 'org',
  homeOrganizationId: 'org',
  person: { id: 'u-sam', formerUserIds: ['old-sam'] },
  opened: sam,
  stored: sam,
  next: { ...sam, firstName: 'Samuel' },
  writer: { userId: 'admin', isAdmin: true, managesOperative: false, platform: 'web' },
  sameEmailAccounts: [],
  staffRows: [
    { collection: 'operatives', id: 'row-sam', email: 'site@x.test', firstName: 'Sam', surname: 'Lee' },
    { collection: 'operatives', id: 'row-kim', email: 'site@x.test', firstName: 'Kim', surname: 'Ray' },
    { collection: 'managers', id: 'row-linked', email: 'site@x.test', firstName: 'S.', surname: 'Lee', linkedUserId: 'OLD-SAM' },
    { collection: 'managers', id: 'row-blank', email: 'site@x.test' },
  ],
  nowMs: 1,
  ...over,
})
const rows = (over: Partial<PersonIdentityInput>) =>
  personIdentityWrites(input(over)).writes.map((write) => write.path).filter((path) => /operatives|managers/.test(path))

test('1.188.0 a name saved while the email could not be checked never renames a colleague on the same address', () => {
  assert.deepEqual(rows({ emailUnread: true }), ['organizations/org/operatives/row-sam', 'organizations/org/managers/row-linked'])
})

test('1.188.0 with the accounts read the rows are as before', () => {
  assert.equal(rows({}).length, 4)
  const kim = { id: 'u-kim', email: 'site@x.test', firstName: 'Kim', surname: 'Ray', passwordSet: true }
  assert.deepEqual(rows({ sameEmailAccounts: [kim], emailClaimUserId: 'u-sam' }).includes('organizations/org/operatives/row-kim'), false)
})
