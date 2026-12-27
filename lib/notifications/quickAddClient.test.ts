import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('point 82: "Quick add client" on the job form tells the other admins once the client is saved', () => {
  const form = readFileSync(new URL('../../components/projects/ProjectForm.tsx', import.meta.url), 'utf8')
  const start = form.indexOf('const addQuickClient = async')
  const add = form.slice(start, form.indexOf('\n  }\n', start))
  assert.match(add, /await createClient\([\s\S]*notifyClientCreated\(\{ organizationId: organization\.id, client, actor: user, users: foldedUsers \}\)/)
})

test('"Quick add client" adds the client once and leaves what was typed meanwhile alone', () => {
  const form = readFileSync(new URL('../../components/projects/ProjectForm.tsx', import.meta.url), 'utf8')
  const start = form.indexOf('const addQuickClient = async')
  const add = form.slice(start, form.indexOf('\n  }\n', start))
  // A second press while the server has not answered does nothing, and the button shows it.
  assert.match(add, /\|\| addingClient\) return\s+setAddingClient\(true\)[^]*await createClient\([^]*\} finally \{\s+setAddingClient\(false\)/)
  assert.match(form, /onClick=\{addQuickClient\} disabled=\{addingClient\}/)
  // The form as it is now, never the one of the press.
  assert.match(add, /setForm\(\(current\) => \(\{ \.\.\.current, clientId: client\.id \}\)\)/)
  assert.doesNotMatch(add, /setForm\(\{ \.\.\.form/)
  // Refused: the name stays in the box with the reason under it.
  const refused = add.slice(add.indexOf('} catch (err) {'), add.indexOf('} finally {'))
  assert.match(refused, /setNewClientError\(plainErrorMessage\(err, /)
  assert.match(refused, /return/)
  assert.doesNotMatch(refused, /setNewClientName/)
})
