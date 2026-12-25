/** An address of a company abroad is looked up in its own country; a UK address exactly as before. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { geocodeQuery } from './geocodingServer'

async function asked(query: string, country?: string): Promise<string[]> {
  const urls: string[] = []
  const before = globalThis.fetch
  globalThis.fetch = (async (url: string | URL) => {
    urls.push(String(url))
    return new Response('[]', { status: 200 })
  }) as typeof fetch
  try {
    await geocodeQuery(query, country)
  } finally {
    globalThis.fetch = before
  }
  return urls
}

test('the country of the company goes with the address', async () => {
  const uk = await asked('1 High Street, Leeds, LS1 1AA')
  assert.deepEqual(uk, await asked('1 High Street, Leeds, LS1 1AA', 'GB'))
  assert.ok(uk.some((url) => url.includes('postcodes.io')) && uk.some((url) => url.includes('bbox=')) && uk.some((url) => url.includes('countrycodes=gb')))
  const abroad = await asked('1 Main Street, Dublin', 'IE')
  assert.equal(abroad.length, 1)
  assert.match(abroad[0], /countrycodes=ie/)
})
