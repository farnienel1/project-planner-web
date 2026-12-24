import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextRamsVersion } from './hsTalks.ts'

test('next RAMS copy increments version for the same title', () => {
  const docs = [
    { title: 'Electrical RAMS', version: 1 },
    { title: 'electrical rams', version: 2 },
    { title: 'Plumbing RAMS', version: 4 },
  ]
  assert.equal(nextRamsVersion(docs, 'Electrical RAMS'), 3)
  assert.equal(nextRamsVersion(docs, 'New RAMS'), 1)
})
