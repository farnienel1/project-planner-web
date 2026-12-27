import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { orMapNotLoaded } from '@/components/home/dashboard/MapNotLoaded'

test('a map script that does not arrive costs Home its map card, not the page', async () => {
  const missing = Object.assign(new Error('Loading chunk 4711 failed.'), { name: 'ChunkLoadError' })
  const card = await orMapNotLoaded(Promise.reject(missing))
  assert.match(renderToStaticMarkup(createElement(card.default)), /The map could not be loaded\. Reload the page\./)
  assert.match(readFileSync('components/home/dashboard/MapNotLoaded.tsx', 'utf8'), /catch\(\(error\) => \{\s+reportCaught\(error\)/)
  const Map = () => null
  assert.equal((await orMapNotLoaded(Promise.resolve({ default: Map }))).default, Map)
  assert.match(readFileSync('components/home/HomeScreen.tsx', 'utf8'), /dynamic\(\(\) => orMapNotLoaded\(import\('@\/components\/home\/dashboard\/SiteMapHomeCard'\)\)/)
})
