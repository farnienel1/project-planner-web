/** P63 / P64: web's Warnings screen, Dismiss, admin notice and qualification dismissal are what they were before the rules moved, but for "an" in the notice and "for everyone" on an expired qualification's card (see the fixtures). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { goldenRecord } from './warningCardsGolden.fixtures.ts'

const recorded = JSON.parse(readFileSync(new URL('./warningCardsGolden.json', import.meta.url), 'utf8'))

test('Warnings cards and Dismiss: web behaves as recorded at 1.147.0, but for "an" in the notice and "for everyone" on an expired qualification', async (t) => {
  const now = JSON.parse(JSON.stringify(await goldenRecord()))
  assert.deepEqual(Object.keys(now), Object.keys(recorded))
  for (const area of Object.keys(recorded)) {
    await t.test(area, () => assert.deepEqual(now[area], recorded[area]))
  }
})
