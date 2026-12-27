import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { escapeHtml } from '../security/htmlEscape'

/** The map library writes a pin's label into the page as HTML: a job's site name must stay text there. */
const ROOT = join(__dirname, '../..')
const sources = readdirSync(join(ROOT, 'components'), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => ({ file, text: readFileSync(join(ROOT, 'components', file), 'utf8') }))

test('every label on a map pin is escaped', () => {
  const labels = sources.flatMap(({ file, text }) =>
    [...text.matchAll(/\.bindPopup\(\s*(`[^`]*`|[^\n]+)/g)].map((match) => ({ file, label: match[1] }))
  )
  assert.deepEqual([...new Set(labels.map(({ file }) => file))].sort(), ['projects/SiteLocationMap.tsx', 'site-map/SiteMapBoard.tsx'])
  for (const { file, label } of labels) {
    const values = label.startsWith('`') ? [...label.matchAll(/\$\{([^}]*)\}/g)].map((match) => match[1]) : [label]
    // `jobLabel` is escaped where it is made; a count is a number.
    for (const value of values) assert.ok(/^(escapeHtml\(|jobLabel$|entry\.bookingCount$)/.test(value), `${file}: ${value}`)
  }
  assert.match(sources.find(({ file }) => file.endsWith('SiteMapBoard.tsx'))!.text, /const jobLabel = entry\.jobNumber \? `#\$\{escapeHtml\(/)
})

test('a site name with code in it is shown, not run', () => {
  const shown = escapeHtml('<img src=x onerror="fetch(\'//elsewhere.test\')">')
  assert.doesNotMatch(shown, /[<>"']/)
  assert.equal(escapeHtml('Unit 4, Smith & Sons'), 'Unit 4, Smith &amp; Sons')
})

test('every map drawn with OpenStreetMap shows its credit', () => {
  const maps = sources.filter(({ text }) => text.includes('tile.openstreetmap.org'))
  assert.equal(maps.length, 3)
  for (const { file, text } of maps) {
    assert.match(text, /attribution: '&copy; OpenStreetMap contributors'/, file)
    assert.doesNotMatch(text, /attributionControl: false/, file)
  }
})
