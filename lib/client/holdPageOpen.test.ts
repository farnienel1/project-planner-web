/**
 * Deactivating somebody saves their profile, closes it, and only then ends their company access, their Operatives entry
 * and their jobs. A tab closed in between left those as they were and told nobody.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { holdPageOpen } from './holdPageOpen.ts'

const browser = new EventTarget()
const asks = () => !browser.dispatchEvent(new Event('beforeunload', { cancelable: true }))
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
;(globalThis as { window?: unknown }).window = browser

test('the browser asks until the last of the writes is answered, refused ones too', async () => {
  assert.equal(asks(), false)
  let saved = () => {}
  let refused = (_reason: Error) => {}
  void holdPageOpen(new Promise<void>((resolve) => { saved = resolve }))
  const second = holdPageOpen(new Promise<void>((_resolve, reject) => { refused = reject }))
  assert.equal(asks(), true)
  saved()
  await settled()
  assert.equal(asks(), true, 'one still runs')
  refused(new Error('refused'))
  await assert.rejects(second, /refused/)
  await settled()
  assert.equal(asks(), false)
})

test('a write that is never answered does not ask for ever', async () => {
  void holdPageOpen(new Promise(() => {}), 5)
  assert.equal(asks(), true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(asks(), false)
})

test('every write that follows a save of a person holds the page', () => {
  const source = readFileSync(join(process.cwd(), 'components/users/EditUserProfile.tsx'), 'utf8')
  assert.equal(source.match(/\bafterPrimaryWrite\(/g)?.length, 1)
  assert.match(source, /afterPrimaryWrite\(label, holdPageOpen\(work\)\)/)
  for (const step of ['removeFromManagedJobs', 'syncLinkedOperative']) assert.ok(source.includes(`followUp('${step}'`) || source.includes(`followUp(\n            '${step}'`), step)
})
