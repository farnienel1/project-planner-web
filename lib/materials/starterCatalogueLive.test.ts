/** Who finishes a new company's ready-made materials list, and when. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { useAuthStore } from '../stores/authStore'
import { useOrganizationDocumentStore } from '../stores/organizationDocumentStore'
import { installStarterCatalogueFinish, starterCatalogueToFinish } from './starterCatalogueLive'
import { STARTER_CATALOGUE_ON_ITS_WAY } from './starterCatalogueProgress'

const ORG = '3f9d5b10-3333-4333-8333-e0e0e0e0e0e0'
const ANN = { id: 'ann', firstName: 'Ann', surname: 'Test', permissions: { adminAccess: true } }
const open = (user: object | null, data: object | null, organizationId = ORG) => {
  useAuthStore.setState({ user, organization: { id: ORG, name: 'Lee Ltd' } } as never)
  useOrganizationDocumentStore.setState({ organizationId, data, loaded: true, error: null } as never)
}
const UNFINISHED = { settings: STARTER_CATALOGUE_ON_ITS_WAY }

test('an admin finishes it, and only for the company that is open', () => {
  open(ANN, UNFINISHED)
  assert.deepEqual(starterCatalogueToFinish(), { organizationId: ORG, createdByUserId: 'ann', createdByName: 'Ann Test' })
  for (const permissions of [{ manager: true }, { operativeMode: true }]) {
    open({ ...ANN, permissions }, UNFINISHED)
    assert.equal(starterCatalogueToFinish(), null)
  }
  for (const data of [null, { settings: {} }, { ...UNFINISHED, starterMaterialCatalogueVersion: 2 }]) {
    open(ANN, data)
    assert.equal(starterCatalogueToFinish(), null)
  }
  open(ANN, UNFINISHED, 'another')
  assert.equal(starterCatalogueToFinish(), null)
})

test('it is asked for once a visit, when the company has loaded, and a failure is quiet', async () => {
  open(ANN, null)
  const asked: string[] = []
  const stop = installStarterCatalogueFinish(async ({ organizationId }) => {
    asked.push(organizationId)
    throw new Error('no connection')
  })
  assert.deepEqual(asked, [])
  open(ANN, UNFINISHED)
  open(ANN, { settings: { starterMaterialCatalogueBatches: 3 } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(asked, [ORG])
  stop()
})

test('the 4,037 items are not part of every page', () => {
  const source = readFileSync(new URL('./starterCatalogueLive.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^import .*lib\/materials\/starterCatalogue'/m)
  assert.match(source, /await import\('@\/lib\/materials\/starterCatalogue'\)/)
})
