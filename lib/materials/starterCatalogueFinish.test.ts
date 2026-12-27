/**
 * A new company's materials list arrived part filled: its batches were sent while the browser left for the payment page,
 * and a list with rows was never added to again. Web's own code on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, refused, resetFirestore, store, trouble, writes } from '../testing/firestoreFake.ts'
import { STARTER_CATALOGUE_ON_ITS_WAY, starterCatalogueBatchesSaved } from './starterCatalogueProgress.ts'

const { seedStarterMaterialCatalogue, starterCatalogueItems, STARTER_CATALOGUE_VERSION } =
  loadWithFakeFirestore<typeof import('./starterCatalogue.ts')>('../materials/starterCatalogue.ts')
const COMPANY = 'organizations/org'
const LIST = `${COMPANY}/materialCatalogue`
const ids = starterCatalogueItems('ann', 'Ann').map((item) => item.id)
const item = (at: number) => `${LIST}/${ids[at]}`
const rows = () => [...store.keys()].filter((path) => path.startsWith(`${LIST}/`))
const company = () => store.get(COMPANY) as Record<string, unknown>
const NEW_COMPANY = { name: 'Lee Ltd', settings: { currencyCode: 'GBP', ...STARTER_CATALOGUE_ON_ITS_WAY } }
const setUp = () => seedStarterMaterialCatalogue({ organizationId: 'org', createdByUserId: 'ann', createdByName: 'Ann' })
const dashboard = () => seedStarterMaterialCatalogue({ organizationId: 'org', createdByUserId: 'bo', createdByName: 'Bo', finishOnly: true })
/** The browser leaves: the batch that holds item 800 is never saved. */
async function cutShort() {
  refused.add(item(800))
  await assert.rejects(setUp())
  refused.clear()
}

beforeEach(() => resetFirestore({ [COMPANY]: { ...NEW_COMPANY } }))

test('a list that is cut short is finished on the dashboard, and then left alone for good', async () => {
  await cutShort()
  assert.equal(rows().length, 800)
  assert.equal(starterCatalogueBatchesSaved(company()), 2)
  // Before the rest arrives an admin deletes one item and renames another.
  store.delete(item(3))
  store.set(item(4), { ...store.get(item(4)), name: 'Our name' })
  assert.deepEqual(await dashboard(), { seeded: ids.length - 800, skipped: false })
  assert.equal(rows().length, ids.length - 1)
  assert.equal(store.has(item(3)), false)
  assert.equal(store.get(item(4))?.name, 'Our name')
  assert.equal(company().starterMaterialCatalogueVersion, STARTER_CATALOGUE_VERSION)
  assert.deepEqual(company().settings, { currencyCode: 'GBP' })
  // Emptied on purpose afterwards: nothing comes back, neither here nor from a second try at the set-up.
  for (const path of rows()) store.delete(path)
  writes.length = 0
  for (const again of [dashboard, setUp]) assert.deepEqual(await again(), { seeded: 0, skipped: true })
  assert.deepEqual(writes, [])
})

test('a list of which nothing arrived is filled; with rows of their own in it, it stays theirs', async () => {
  assert.equal((await dashboard()).seeded, ids.length)
  resetFirestore({ [COMPANY]: { ...NEW_COMPANY }, [`${LIST}/own`]: { name: 'Clips' } })
  assert.equal((await dashboard()).seeded, 0)
  assert.deepEqual([rows().length, starterCatalogueBatchesSaved(company()), company().starterMaterialCatalogueVersion], [1, null, undefined])
})

test('a company from before this is never touched, whatever is in its list', async () => {
  for (const list of [{}, { [item(0)]: { name: 'Kept' } }]) {
    for (const before of [{ name: 'Old Ltd', settings: {} }, { name: 'Old Ltd' }, { ...NEW_COMPANY, starterMaterialCatalogueVersion: 1 }]) {
      resetFirestore({ [COMPANY]: before, ...list })
      assert.deepEqual(await dashboard(), { seeded: 0, skipped: true })
      assert.deepEqual(writes, [])
    }
  }
})

test('a batch that another tab saved meanwhile, or whose answer got lost, is not sent again', async () => {
  await cutShort()
  writes.length = 0
  trouble.meanwhile.push(() => {
    for (let at = 800; at < 1200; at += 1) store.set(item(at), { name: 'From the other tab' })
    store.set(COMPANY, { ...NEW_COMPANY, settings: { currencyCode: 'GBP', starterMaterialCatalogueBatches: 3 } })
  })
  trouble.lostAnswers = 1
  await dashboard()
  const sent = writes.filter((write) => write.path.startsWith(`${LIST}/`)).map((write) => write.path)
  assert.equal(sent.length, ids.length - 1200)
  assert.equal(new Set(sent).size, sent.length)
  assert.equal(store.get(item(800))?.name, 'From the other tab')
  assert.equal(rows().length, ids.length)
})

test('the mark is made with the company, not after it, and not on a second try', () => {
  const source = readFileSync(new URL('../orgSetup/createOrganization.ts', import.meta.url), 'utf8')
  const fields = source.slice(source.indexOf('organizationCreateFields({'), source.indexOf('?? {}'))
  assert.match(fields, /settings: skipOptional \|\| reusedPendingOrganization \? nestedSettings : \{ \.\.\.nestedSettings, \.\.\.STARTER_CATALOGUE_ON_ITS_WAY \}/)
})
