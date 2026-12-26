/**
 * P544: the website's clash cards, their booking rows and their Dismiss are what they were before the builder moved to the rulebook.
 * 1.179.0 recorded one change: a job stored in another letter case ("p1" for "P1") now has its name (§1 "Job keys").
 * 1.187.0 (owner, 26 Dec, point 102) recorded one more: a booking without times on a Saturday is measured with Saturday's own hours.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { goldenRecord } from './clashEntriesGolden.fixtures.ts'

const recorded = JSON.parse(readFileSync(new URL('./clashEntriesGolden.json', import.meta.url), 'utf8'))

test('Clash cards: web behaves as recorded at 1.150.0', async (t) => {
  const now = JSON.parse(JSON.stringify(await goldenRecord()))
  assert.deepEqual(Object.keys(now), Object.keys(recorded))
  for (const area of Object.keys(recorded)) {
    await t.test(area, () => assert.deepEqual(now[area], recorded[area]))
  }
})
