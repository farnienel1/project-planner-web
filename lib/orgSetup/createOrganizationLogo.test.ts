/** A logo chosen at sign-up that does not upload: the company is made all the same, and the wizard is told. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'
import { createDefaultOrgSetupSettings } from './orgSetupSettings.ts'

const { createPendingOrganization } = loadWithFakeFirestore<typeof import('./createOrganization.ts')>('../orgSetup/createOrganization.ts')
const { getFirebaseAuth } = loadWithFakeFirestore<typeof import('../firebase/ensureFirebase.ts')>('@/lib/firebase/ensureFirebase')

/** The server has let the founder into every company there is. */
const claims = () => ({ v: 1, u: [], o: Object.fromEntries([...store.keys()].filter((path) => /^organizations\/[^/]+$/.test(path)).map((path) => [path.split('/')[1].toLowerCase(), ['admin', 'admin', 'c']])) })

async function signUp(logoFile: File | null) {
  resetFirestore()
  signInAs('ann')
  Object.assign(getFirebaseAuth().currentUser!, { getIdTokenResult: async () => ({ claims: claims() }) })
  const settings = createDefaultOrgSetupSettings()
  return createPendingOrganization({
    email: 'ann@x.test', firstName: 'Ann', surname: 'Lee', organizationName: 'Lee Ltd', planKey: 'month',
    orgSetupSettings: { ...settings, identity: { ...settings.identity, logoFile } },
  })
}

test('a logo that cannot be uploaded never stops the sign-up, and is reported', async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    // The fake has no file storage: every upload fails.
    const made = await signUp(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' }))
    assert.equal(made.logoUploaded, false)
    assert.equal((store.get(`organizations/${made.organizationId}`) as { name: string }).name, 'Lee Ltd')
    assert.ok(store.has('users/ann'))
  } finally {
    console.warn = warn
  }
})

test('nothing is reported when no logo was chosen', async () => {
  assert.equal('logoUploaded' in (await signUp(null)), false)
})
