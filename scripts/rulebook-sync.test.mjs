import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previousReleaseRef } from './rulebook-sync.mjs'

const versions = { HEAD: '1.125.0', c3: '1.125.0', c2: '1.124.0', c1: '1.124.0', c0: '1.123.0' }
const io = { rulebookAt: (ref) => (versions[ref] ? `Version: ${versions[ref]}\n` : null), history: () => ['c3', 'c2', 'c1', 'c0'] }

test('a hand-off compares with the previous release, not the release itself', () => {
  assert.equal(previousReleaseRef('HEAD', '1.125.0', io), 'c2')
})
test('an unbumped base is used as given', () => {
  assert.equal(previousReleaseRef('c1', '1.125.0', io), 'c1')
})
test('no earlier version: null', () => {
  assert.equal(previousReleaseRef('HEAD', '1.125.0', { ...io, history: () => ['c3'] }), null)
})
