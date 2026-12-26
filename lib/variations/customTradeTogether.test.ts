/** Two people add a trade to the company's list in the same second (web's own storage on the in-memory Firestore). */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, store, writes } from '../testing/firestoreFake.ts'

const { loadCustomTrades, saveCustomTrade } = loadWithFakeFirestore<typeof import('./variationStorage.ts')>('../variations/variationStorage.ts')
const PATH = 'organizations/org-1/settings/variationTrades'

beforeEach(() => resetFirestore({}))

for (const [when, before] of [['a list is stored', ['Tiler']], ['no list is stored yet', null]] as const)
  test(`both trades are kept when ${when}`, async () => {
    if (before) store.set(PATH, { customTrades: [...before] })
    await Promise.all([saveCustomTrade('org-1', ' Roofer '), saveCustomTrade('org-1', 'Glazier')])
    assert.deepEqual(await loadCustomTrades('org-1'), [...(before ?? []), 'Roofer', 'Glazier'])
  })

test('a trade already in the list, in any letter case, is not written; the answer is the list as shown', async () => {
  store.set(PATH, { customTrades: ['Tiler'] })
  assert.deepEqual(await saveCustomTrade('org-1', 'TILER'), ['Tiler'])
  assert.equal(writes.length, 0)
  assert.deepEqual(await saveCustomTrade('org-1', 'Roofer'), ['Tiler', 'Roofer'])
})
