/** The owner console's response and notes boxes keep what somebody typed. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { refilledBox } from './refilledBox.ts'

test('a box is refilled when another request is opened or nobody typed in it, and only then', () => {
  assert.equal(refilledBox('half a reply', null, 'Stored on the other request'), 'Stored on the other request')
  assert.equal(refilledBox('', '', 'Notes that came later'), 'Notes that came later')
  assert.equal(refilledBox('Old', 'Old', 'New'), 'New')
  assert.equal(refilledBox('half a reply', '', ''), 'half a reply', 'the status changed, the reply is not sent')
  assert.equal(refilledBox('Old, and more', 'Old', 'New'), 'Old, and more')
})

test('text typed while a save is on its way stays', () => {
  assert.equal(refilledBox('Call Joe. And Ann', '', 'Call Joe.'), 'Call Joe. And Ann')
  assert.equal(refilledBox('Call Joe.', '', 'Call Joe.'), 'Call Joe.')
})

test('the console fills both boxes in this one way', () => {
  const screen = readFileSync(new URL('../../components/developer/DeveloperFeedbackDetail.tsx', import.meta.url), 'utf8')
  const fills = [...screen.matchAll(/set(Response|Notes)\((?!e\.target)([^\n]*)\)\n/g)].map((found) => `${found[1]} ${found[2]}`)
  assert.deepEqual(fills, [
    'Response refilledBox(response, before && before.response, storedResponse)',
    'Notes refilledBox(notes, before && before.notes, storedNotes)',
  ])
  assert.match(screen, /const before = filled\?\.id === suggestion\.id \? filled : null/)
})
