/** §13: a new project or small works made on the website tells the other admins, as the iPhone does (`jobCreatedNotices`). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { User } from '../../types/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

const { notifyJobCreated } = loadWithFakeFirestore<typeof import('./companyActivity.ts')>('../notifications/companyActivity.ts')

const ORG = 'org-1'
const user = (id: string, firstName: string, role: string) =>
  ({ id, email: `${id}@site.example`, firstName, surname: 'Lee', role, organizationId: ORG, isActive: true, passwordSet: true, permissions: {}, formerUserIds: [] }) as unknown as User
const [ann, ben, max] = [user('u-ann', 'Ann', 'admin'), user('u-ben', 'Ben', 'admin'), user('u-max', 'Max', 'manager')]
const rows = () => [...store].filter(([path]) => path.includes('/notifications/')).map(([, row]) => row)

test('the other admins get one row each, in the iPhone’s words; sent again it stays one', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  signInAs(ann.id)
  const send = (id: string, collection: 'projects' | 'smallWorks') =>
    notifyJobCreated({ organizationId: ORG, job: { id, jobNumber: 'C646', siteName: 'Lancelot Place' }, collection, actor: ann, users: [ann, ben, max] })
  await send('job-1', 'projects')
  await send('job-1', 'projects')
  await send('job-2', 'smallWorks')
  assert.deepEqual(rows().map((row) => [row.type, row.title, row.message, row.userId, row.actorUserId, row.relatedId, row.catalogue]), [
    ['project_created', 'New Project', 'Ann Lee added a new project: C646 · Lancelot Place', 'u-ben', 'u-ann', 'job-1', 'projects'],
    ['small_works_created', 'New Small Works', 'Ann Lee added new small works: C646 · Lancelot Place', 'u-ben', 'u-ann', 'job-2', 'smallWorks'],
  ])
})

test('the job form sends it after the save of a new job only', () => {
  const form = readFileSync(new URL('../../components/projects/ProjectForm.tsx', import.meta.url), 'utf8')
  assert.match(form, /await saveProject\(input, collection, \{ base: openedJob \}\)[\s\S]{0,200}if \(creating\) \{[\s\S]{0,300}notifyJobCreated\(/)
})
