/** An address of a company abroad is looked up in its own country; a UK address exactly as before. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { buildGeocodeCandidates } from './geocodingCandidates'
import { geocodeQuery, geocodeSiteInput } from './geocodingServer'
import { loadWithFakeFirestore } from '../testing/firestoreFake.ts'

const asked = (query: string, country?: string) => urlsOf(() => geocodeQuery(query, country))

async function urlsOf(look: () => Promise<unknown>): Promise<string[]> {
  const urls: string[] = []
  const before = globalThis.fetch
  globalThis.fetch = (async (url: string | URL) => {
    urls.push(String(url))
    return new Response('[]', { status: 200 })
  }) as typeof fetch
  try {
    await look()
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

test("a job's address is looked up in the company's own country too, without the UK's postcodes and name", async () => {
  const site = { addressLine1: '1 Main Street', townCity: 'Dublin', postcode: 'D02 X285', siteName: 'Dock' }
  const abroad = await urlsOf(() => geocodeSiteInput(site, 'IE'))
  assert.ok(abroad.length > 0 && abroad.every((url) => url.includes('countrycodes=ie') && !/United/.test(url)), abroad.join('\n'))
  const uk = { addressLine1: '1 High Street', townCity: 'Leeds', postcode: 'LS1 1AA' }
  assert.deepEqual(await urlsOf(() => geocodeSiteInput(uk)), await urlsOf(() => geocodeSiteInput(uk, 'GB')))
  assert.ok(buildGeocodeCandidates(uk).includes('LS1 1AA, United Kingdom'))
})

test('a country stored as "UK", as a region, or not at all is read by the rulebook, so a UK job is never looked up abroad', async () => {
  const { geocodeSiteProject } = loadWithFakeFirestore<typeof import('./geocoding.ts')>('../maps/geocoding.ts')
  const sent: unknown[] = []
  const before = globalThis.fetch
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)).country ?? 'GB')
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  try {
    for (const stored of ['UK', 'uk', 'GB-SCT', 'IE-D', 'ie ', '', null, undefined, 'Ireland']) await geocodeSiteProject({ addressLine1: 'Briggate', townCity: 'Leeds' }, stored)
  } finally {
    globalThis.fetch = before
  }
  assert.deepEqual(sent, ['GB', 'GB', 'GB', 'IE', 'IE', 'GB', 'GB', 'GB', 'GB'])
  assert.equal(readFileSync('app/api/geocode/route.ts', 'utf8').match(/const country = normalizeCompanyCountryCode\(/g)?.length, 2)
})

test('the two places that look up a job address give the country', () => {
  const page = readFileSync('components/projects/ProjectLocationPage.tsx', 'utf8')
  assert.match(page, /null,\s+countryCode\s+\)\.then/)
  const picker = readFileSync('components/site-map/SitePinPickerSheet.tsx', 'utf8')
  assert.equal(picker.match(/geocodeSiteProject\(addressFields, countryCode\)/g)?.length, 2)
})

test("a job's Location page tells an address that is not known from a look-up without an answer", async () => {
  const { geocodeSiteProject, resolveSiteCoordinate } = loadWithFakeFirestore<typeof import('./geocoding.ts')>('../maps/geocoding.ts')
  const site = { addressLine1: 'Briggate', townCity: 'Leeds' }
  const before = globalThis.fetch
  const seen: unknown[] = []
  try {
    for (const answer of [() => new Response('{}', { status: 404 }), () => new Response('{}', { status: 429 }), () => new Response('{}', { status: 500 }), () => Promise.reject(new Error('offline'))]) {
      globalThis.fetch = (async () => answer()) as typeof fetch
      seen.push([await resolveSiteCoordinate(site, null, 'GB'), await geocodeSiteProject(site, 'GB')])
    }
  } finally {
    globalThis.fetch = before
  }
  assert.deepEqual(seen, [[null, null], ['noAnswer', null], ['noAnswer', null], ['noAnswer', null]], 'the pin picker still hears "no point"')
  const page = readFileSync('components/projects/ProjectLocationPage.tsx', 'utf8')
  assert.match(page, /setGeocoded\(point \?\? 'notFound'\)[\s\S]{0,60}\(\) => \{\s+if \(!cancelled\) setGeocoded\('noAnswer'\)/, 'nothing found, and a look-up that broke off')
  assert.match(page, /geocoded === 'notFound'\s+\? 'We could not find this address\. Set a pin\.'\s+: geocoded === 'noAnswer'\s+\? 'The address could not be looked up\. Try again later or set a pin\.'\s+: 'Finding map pin…'/)
})
