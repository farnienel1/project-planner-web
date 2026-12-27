import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { MissingDocumentError } from '@/lib/firebase/partialWrite'
import { notShownMessage, plainErrorMessage } from './plainError'

const sdk = (code: string, message: string) => Object.assign(new Error(message), { name: 'FirebaseError', code })

test("a failure speaks in the app's own sentence, never Firebase's", () => {
  const missing = new MissingDocumentError('organizations/o/wholesalers/w')
  assert.equal(plainErrorMessage(missing, 'Could not save'), missing.message)
  assert.equal(plainErrorMessage(new Error('Set 2 payment dates.'), 'Could not save'), 'Set 2 payment dates.')
  assert.equal(
    plainErrorMessage(sdk('permission-denied', 'Missing or insufficient permissions.'), 'Could not save'),
    'Could not save. The server refused it.'
  )
  assert.equal(
    plainErrorMessage(sdk('storage/unauthorized', "Firebase Storage: User does not have permission to access 'x'."), 'It could not be saved.'),
    'It could not be saved. The server refused it.'
  )
  assert.equal(
    plainErrorMessage(sdk('auth/invalid-credential', 'Firebase: Error (auth/invalid-credential).'), 'Failed to change password'),
    'Failed to change password. The password is not right.'
  )
  assert.equal(
    plainErrorMessage(sdk('unavailable', 'Failed to get document because the client is offline.'), 'Could not load'),
    'Could not load. Check your connection and try again.'
  )
  // Wrapped in a plain error on the way: still never the database's words.
  assert.equal(plainErrorMessage(new Error('Missing or insufficient permissions.'), 'Could not save'), 'Could not save. The server refused it.')
  assert.equal(plainErrorMessage(sdk('internal', 'An internal error has occurred.'), 'Could not save'), 'Could not save')
})

test('a page of one record tells "not here" from "could not be read"', () => {
  const shown = (error: unknown) => notShownMessage(error, 'Project not found.', 'Could not load this project.')
  assert.equal(shown(sdk('permission-denied', 'Missing or insufficient permissions.')), 'Project not found.', 'of another company')
  assert.equal(shown(sdk('unavailable', 'Failed to get document because the client is offline.')), 'Could not load this project. Check your connection and try again.')
})

test('inside another sentence the reason takes the place of the words in small letters', () => {
  const refused = sdk('permission-denied', 'Missing or insufficient permissions.')
  assert.equal(plainErrorMessage(refused, 'unknown error'), 'The server refused it')
  assert.equal(plainErrorMessage(refused, 'the server refused it.'), 'The server refused it.')
  assert.equal(plainErrorMessage(sdk('internal', 'INTERNAL'), 'unknown error'), 'unknown error')
  assert.equal(plainErrorMessage(new Error('This file is too large.'), 'unknown error'), 'This file is too large')
  assert.equal(plainErrorMessage(new Error('This file is too large.'), ''), 'This file is too large.')
  assert.equal(plainErrorMessage(refused, ''), '')
  assert.equal(plainErrorMessage(refused, 'The save was refused.'), 'The save was refused.')
  assert.equal(plainErrorMessage('nope', 'Could not save.'), 'Could not save.')
  assert.equal(plainErrorMessage(new Error(''), 'Could not save.'), 'Could not save.')
})

test('"Try again" is said once', () => {
  const offline = sdk('unavailable', 'Failed to get document because the client is offline.')
  assert.equal(plainErrorMessage(offline, 'Could not save this client. Try again.'), 'Could not save this client. Check your connection and try again.')
  assert.equal(plainErrorMessage(offline, 'Could not save this client. Please try again.'), 'Could not save this client. Check your connection and try again.')
  assert.equal(plainErrorMessage(sdk('internal', 'INTERNAL'), 'Could not save this client. Try again.'), 'Could not save this client. Try again.')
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

test('no screen shows an error the way Firebase wrote it', () => {
  const app = new URL('../../app/', import.meta.url).pathname
  for (const file of [...screens(root), ...screens(app)]) {
    if (/\/(developer|owner)\//.test(file)) continue
    const source = readFileSync(file, 'utf8')
    const raw =
      source.match(/(\w+) instanceof Error(?:\s+&& \1\.message)?\s+\? \1\.message\s+: (?!'')\S+/) ??
      source.match(/\((\w+)(?:: \w+)?\) => set\w*Error\(\1\.message\)/)
    assert.equal(raw?.[0], undefined, file)
  }
})
