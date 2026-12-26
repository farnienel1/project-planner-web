import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadWithFakeFirestore, resetFirestore, unreadable } from '../testing/firestoreFake'

test('the entries a former person is linked against: all of them as stored, or null when they could not be read', async () => {
  const { loadFormerPersonLinkEntries } = loadWithFakeFirestore<typeof import('./formerPeople')>('../people/formerPeople.ts')
  resetFirestore({
    'organizations/o1/operatives/op-7': { id: 'copied', name: 'Sam Reed', email: 'sam@x.test' },
    'organizations/o1/operatives/op-8': {},
    'organizations/o2/operatives/op-9': { email: 'jane@x.test' },
  })
  assert.deepEqual((await loadFormerPersonLinkEntries({} as never, 'o1'))?.map((row) => [row.id, row.email]), [['op-7', 'sam@x.test'], ['op-8', undefined]])
  unreadable.add('organizations/o1/operatives')
  assert.equal(await loadFormerPersonLinkEntries({} as never, 'o1'), null)
})

test('Add User asks both rules with the same accounts and entries, and links nothing while either is not read', () => {
  const screen = readFileSync(new URL('../../components/users/AddUserScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /formerPeopleForEmail\(\{ email, formerPeople, roster: formerLinkAccounts\(organization\.id\)\.roster, operatives: linkEntries \}\)/)
  assert.match(screen, /const rosterUnread = accounts\.unread \|\| linkEntries === null/)
  assert.match(screen, /formerPersonLinkWriteFields\(\{[\s\S]{0,200}roster: accounts\.roster,\s*operatives: linkEntries,\s*rosterUnread,/)
})
