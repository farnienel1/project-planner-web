import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('point 82: "Quick add client" on the job form tells the other admins once the client is saved', () => {
  const form = readFileSync(new URL('../../components/projects/ProjectForm.tsx', import.meta.url), 'utf8')
  const start = form.indexOf('const addQuickClient = async')
  const add = form.slice(start, form.indexOf('\n  }\n', start))
  assert.match(add, /await createClient\([\s\S]*notifyClientCreated\(\{ organizationId: organization\.id, client, actor: user, users: foldedUsers \}\)/)
})
