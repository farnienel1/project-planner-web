import assert from 'node:assert/strict'
import test from 'node:test'
import { lookupPostcodes } from './siteMapPostcodeLookup'

test('lookups send only the postcodes, 100 at a time, hand over each batch, and report unreachable batches', async () => {
  const sent: Array<{ url: string; body: unknown }> = []
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { postcodes: string[] }
    sent.push({ url, body })
    if (sent.length === 2) throw new TypeError('Failed to fetch')
    return new Response(
      JSON.stringify({ result: body.postcodes.map((query) => ({ query, result: { latitude: 51, longitude: 0 } })) }),
      { status: 200 }
    )
  }) as unknown as typeof fetch
  const postcodes = Array.from({ length: 150 }, (_, i) => `E${(i % 9) + 1} ${i % 10}A${String.fromCharCode(65 + (i % 26))}`)
  const batches: number[] = []
  const { found, failed } = await lookupPostcodes(['sw1x9hr', 'SW1X 9HR', ...postcodes], {
    fetchImpl: fakeFetch,
    onBatch: (answers) => batches.push(answers.size),
  })
  assert.equal(found.get('SW1X 9HR')?.latitude, 51)
  assert.ok(sent.every((call) => call.url === 'https://api.postcodes.io/postcodes'))
  assert.ok(sent.every((call) => Object.keys(call.body as object).join() === 'postcodes'))
  assert.ok(sent.every((call) => (call.body as { postcodes: string[] }).postcodes.length <= 100))
  assert.equal(batches.length, 1)
  assert.equal(batches[0], 100)
  assert.ok(failed.length > 0)
  assert.ok(failed.every((postcode) => !found.has(postcode)))
  const failing = (async () => new Response('', { status: 503 })) as unknown as typeof fetch
  const down = await lookupPostcodes(['W1F 9QY'], { fetchImpl: failing })
  assert.deepEqual(down.failed, ['W1F 9QY'])
  assert.equal(down.found.size, 0)
})

test('every Leaflet map sits in its own stacking context, under app menus and dialogs (owner bug 24 Nov)', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../../app/brand-shell.css', import.meta.url), 'utf8')
  const rule = /\.sitemap-canvas\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
  assert.match(rule, /isolation:\s*isolate/)
  assert.match(rule, /z-index:\s*0/)
  assert.match(rule, /position:\s*relative/)
  for (const file of ['../../components/projects/SiteLocationMap.tsx', '../../components/site-map/SitePinPickerSheet.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    assert.match(source, /ref=\{(?:containerRef|mapContainerRef)\} className="relative isolate z-0/)
  }
})
