/** Settings → Data health, "Remove row": an entry of somebody whose account may not be read here (web's own code on the in-memory Firestore). */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { hidden, loadWithFakeFirestore, resetFirestore, store, unreadable } from '../testing/firestoreFake.ts'

const { removeLeftoverRosterRow } = loadWithFakeFirestore<typeof import('./removeLeftoverRosterRow.ts')>('../dataHealth/removeLeftoverRosterRow.ts')
const ROW = 'organizations/org-b/managers/row-tom'
const remove = () => removeLeftoverRosterRow({} as never, { organizationId: 'org-b', kind: 'manager', rowId: 'row-tom', deletedBy: 'ann' })

beforeEach(() =>
  resetFirestore({
    'organizations/org-b': { creatorUserId: 'kim', members: { ann: 'admin', tom: 'manager' } },
    'users/tom': { email: 'tom@x.test', firstName: 'Tom', surname: 'Lee', organizationId: 'org-c' },
    [ROW]: { firstName: 'Tom', lastName: 'Lee', email: 'tom@x.test', linkedUserId: 'tom' },
  })
)

test('the entry of a member stays, whether their account may be read or not', async () => {
  assert.deepEqual(await remove(), { action: 'refuse', reason: 'personFound' })
  hidden.add('users/tom')
  assert.deepEqual(await remove(), { action: 'refuse', reason: 'personFound' })
  assert.ok(store.has(ROW))
})

test('the entry of somebody who has left goes, also when their account may not be read any more', async () => {
  store.set('organizations/org-b', { creatorUserId: 'kim', members: { ann: 'admin' } })
  hidden.add('users/tom')
  assert.notEqual((await remove()).action, 'refuse')
  assert.equal(store.has(ROW), false)
})

test('an account that could not be read for another reason removes nothing', async () => {
  unreadable.add('users/tom')
  await assert.rejects(remove())
  assert.ok(store.has(ROW))
})
