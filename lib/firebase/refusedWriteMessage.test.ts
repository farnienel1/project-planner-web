import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { MissingDocumentError, refusedWriteMessage } from './partialWrite'

test('a refused save speaks in the app\'s own sentence, never the database\'s', () => {
  const missing = new MissingDocumentError('organizations/o/wholesalers/w')
  assert.equal(refusedWriteMessage(missing, 'Could not save.'), missing.message)
  assert.equal(refusedWriteMessage(new Error('Set 2 payment dates.'), 'Could not save.'), 'Set 2 payment dates.')
  assert.equal(
    refusedWriteMessage(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }), 'Could not save.'),
    'Could not save.'
  )
  assert.equal(refusedWriteMessage('nope', 'Could not save.'), 'Could not save.')
  assert.equal(refusedWriteMessage(new Error(''), 'Could not save.'), 'Could not save.')
})

const screens = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? screens(join(folder, entry.name)) : entry.name.endsWith('.tsx') ? [join(folder, entry.name)] : []
  )
const root = new URL('../../components/', import.meta.url).pathname

test('a window with a form shows its refusal itself, not on the page behind it', () => {
  const without: string[] = []
  for (const file of screens(root)) {
    const source = readFileSync(file, 'utf8')
    for (const window of source.split('<IosFormModal').slice(1)) {
      const opening = window.slice(0, window.search(/\n\s*>\n|\}>\n/))
      if (/type="submit"/.test(opening) && !/\berror=\{/.test(opening)) without.push(file.slice(root.length))
    }
  }
  assert.deepEqual(without, [])
})

test('the settings pages show a refusal beside Save, never at the top of the page', () => {
  for (const file of screens(join(root, 'settings'))) {
    const source = readFileSync(file, 'utf8')
    for (const bar of source.split('<SaveBar ').slice(1)) {
      assert.match(bar.slice(0, bar.indexOf('\n')), /error=\{/, file.slice(root.length))
    }
  }
})
