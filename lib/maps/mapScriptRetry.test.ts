/** One map script that did not arrive (weak signal) failed every address search and map until the page was reloaded. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { geocodeWithGoogleClient } from '@/lib/maps/googleGeocoderClient'

test('the address search asks for the Google script again after it did not arrive', async () => {
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'test'
  const page = globalThis as unknown as { window?: Record<string, unknown>; document?: unknown }
  const kept = { window: page.window, document: page.document }
  const scripts: Array<{ onload?: () => void; onerror?: () => void }> = []
  page.window = {}
  page.document = { createElement: () => ({}), head: { appendChild: (script: (typeof scripts)[number]) => scripts.push(script) } }
  try {
    const first = geocodeWithGoogleClient('1 High Street')
    scripts[0].onerror?.()
    await assert.rejects(first)

    const second = geocodeWithGoogleClient('1 High Street')
    assert.equal(scripts.length, 2, 'asked for again')
    const location = { lat: () => 51.5, lng: () => -0.1 }
    class Geocoder {
      geocode(_request: unknown, answer: (rows: unknown[], status: string) => void) {
        answer([{ geometry: { location } }], 'OK')
      }
    }
    page.window.google = { maps: { Geocoder } }
    scripts[1].onload?.()
    assert.deepEqual(await second, { latitude: 51.5, longitude: -0.1 })
  } finally {
    Object.assign(page, kept)
  }
})

test('so does the map itself', () => {
  const source = readFileSync(join(process.cwd(), 'lib/maps/leafletLoader.ts'), 'utf8')
  assert.match(source, /leafletPromise\.catch\(\(\) => \{\s+leafletPromise = null/)
})
