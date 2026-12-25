/** P110: the website's share link requests are the rulebook's, and a refusal is thrown with the server's words. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadWithFakeFirestore } from '../testing/firestoreFake.ts'

const client = loadWithFakeFirestore<typeof import('./complianceShareClient.ts')>('../compliance/complianceShareClient.ts')

const asked: { path: string; method?: string; body?: unknown }[] = []
function answer(status: number, body: unknown) {
  asked.length = 0
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    asked.push({ path, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }) as typeof fetch
}

test('make, list and turn off', async () => {
  answer(200, { id: 'link-1', url: 'https://projectplanner.us/shared/compliance/token-1', expiresAtMs: 5, documentCount: 1 })
  assert.equal((await client.createComplianceShareLink('org-1', ['insurance:doc-1'])).url, 'https://projectplanner.us/shared/compliance/token-1')
  assert.deepEqual(asked, [{ path: '/api/compliance/share-links', method: 'POST', body: { organizationId: 'org-1', documents: ['insurance:doc-1'] } }])
  answer(200, {})
  assert.deepEqual(await client.listComplianceShareLinks('org-1'), [])
  assert.deepEqual(asked, [{ path: '/api/compliance/share-links?organizationId=org-1', method: 'GET', body: undefined }])
  answer(200, { ok: true })
  await client.revokeComplianceShareLink('org-1', 'link-1')
  assert.deepEqual(asked, [{ path: '/api/compliance/share-links/revoke', method: 'POST', body: { organizationId: 'org-1', id: 'link-1' } }])
})

test('a refusal is said in the server\'s words, and an answer that is no JSON in the rulebook\'s', async () => {
  answer(403, { error: 'Only an admin can see these links.' })
  await assert.rejects(client.listComplianceShareLinks('org-1'), { message: 'Only an admin can see these links.' })
  answer(502, '<html>')
  await assert.rejects(client.revokeComplianceShareLink('org-1', 'link-1'), { message: 'That did not work. Try again.' })
})
