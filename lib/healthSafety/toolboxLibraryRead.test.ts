/** One failed read of the company-wide talks left them out of every page until the browser was reloaded. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { loadWithFakeFirestore, resetFirestore, unreadable } from '../testing/firestoreFake.ts'

const library = loadWithFakeFirestore<typeof import('./toolboxLibrary.ts')>('../healthSafety/toolboxLibrary.ts')
const EXTRA = 'platformConfig/toolboxTalkLibrary'

test('talks that could not be read are asked for again by the next page, and then kept', async () => {
  resetFirestore({ [EXTRA]: { talks: [{ id: 'X-1', title: 'Working near water' }] } })
  const extra = async () => (await library.loadPlatformToolboxLibrary()).some((talk) => talk.id === 'X-1')
  unreadable.add(EXTRA)
  assert.equal(await extra(), false, 'the built-in talks meanwhile')
  unreadable.delete(EXTRA)
  assert.equal(await extra(), true)
  unreadable.add(EXTRA)
  assert.equal(await extra(), true, 'kept, not read again')
})
