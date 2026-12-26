/** §13, 1.198.0: a manager added on the website is told to the other admins, as on the iPhone (`managerCreatedNotices`). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { User } from '../../types/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

const { notifyManagerCreated } = loadWithFakeFirestore<typeof import('./companyActivity.ts')>('../notifications/companyActivity.ts')

const ORG = 'org-1'
const admin = (id: string, firstName: string) =>
  ({ id, email: `${id}@site.example`, firstName, surname: 'Lee', role: 'admin', organizationId: ORG, isActive: true, passwordSet: true, permissions: {}, formerUserIds: [] }) as unknown as User
const [ann, ben] = [admin('u-ann', 'Ann'), admin('u-ben', 'Ben')]

test('the other admins get one row, sent again it stays one', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  signInAs(ann.id)
  const person = { id: 'u-max', firstName: 'Max', surname: 'Moss', email: 'max@site.example' }
  for (let i = 0; i < 2; i += 1) await notifyManagerCreated({ organizationId: ORG, person, actor: ann, users: [ann, ben] })
  const rows = [...store].filter(([path]) => path.includes('/notifications/')).map(([, row]) => row)
  assert.deepEqual(rows.map((row) => [row.type, row.title, row.message, row.userId, row.relatedId]), [
    ['manager_created', 'New Manager Created', 'Ann Lee created a new manager: Max Moss', 'u-ben', 'u-max'],
  ])
})

test('Add User sends it for a new manager only', () => {
  const invite = readFileSync(new URL('../stores/inviteStore.ts', import.meta.url), 'utf8')
  assert.match(invite, /if \(\(operative \|\| input\.role === 'manager'\) && result\.inviteType === 'new_user'\)/)
  assert.match(invite, /await \(operative \? notifyOperativeCreated : notifyManagerCreated\)\(/)
})
