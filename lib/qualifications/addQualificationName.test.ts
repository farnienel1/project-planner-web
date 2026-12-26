import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the name typed in the Add window never lands on the qualification that is open beside it', () => {
  const page = readFileSync(new URL('../../components/qualifications/QualificationsScreen.tsx', import.meta.url), 'utf8')
  const add = page.slice(page.indexOf('const handleCreate = async'), page.indexOf('const handleEdit = async'))
  assert.match(add, /qualificationNameCheck\(\{ name: newName,/)
  assert.doesNotMatch(add, /setName\(/)
  const window = page.slice(page.indexOf('{addOpen ? ('))
  assert.match(window, /value=\{newName\} onChange=\{\(e\) => setNewName\(/)
  assert.doesNotMatch(window, /\bsetName\(|\{ name,/)
  // The open qualification's box changes only by typing in it or by opening another one.
  assert.equal((page.match(/\bsetName\(/g) || []).length, 2)
})
