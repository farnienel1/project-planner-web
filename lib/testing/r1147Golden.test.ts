/** Rulebook 1.147.0: web's send sheet, Super Admin card and invite check are exactly what they were before the rules moved. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { goldenRecord } from './r1147Golden.fixtures.ts'

const recorded = JSON.parse(readFileSync(new URL('./r1147Golden.json', import.meta.url), 'utf8'))

test('1.147.0: web behaves exactly as recorded at 1.146.0', async (t) => {
  const now = JSON.parse(JSON.stringify(await goldenRecord()))
  assert.deepEqual(Object.keys(now), Object.keys(recorded))
  for (const area of Object.keys(recorded)) {
    await t.test(area, () => {
      assert.deepEqual(Object.keys(now[area]), Object.keys(recorded[area]))
      for (const name of Object.keys(recorded[area])) assert.deepEqual(now[area][name], recorded[area][name], `${area}: ${name}`)
    })
  }
})
