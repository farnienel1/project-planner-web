/**
 * Rulebook 1.198.0 (§14, §16, §24): the evidence of price work and expenses is read by the person, the admins of the
 * company and the person's line manager there. Whether somebody can be a line manager follows their role in the open
 * company, as in Firestore (`roleInOpenCompany.rules.test.ts`), never the one in their own company.
 *
 *   npm run test:rules:storage
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, writeBatch } from 'firebase/firestore'
import { getBytes, ref, uploadBytes } from 'firebase/storage'
import { payeClaimEvidencePath } from '../lib/canonical/claimEvidence.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const A = 'ROS-Alpha'
const B = 'ROS-Beta'
/** Own company, role there, role in B, status in B, and whether they read the evidence in B as a line manager or admin. */
const PEOPLE: Record<string, { home: string; own: Record<string, unknown>; here: string | null; membership?: Record<string, unknown>; may: boolean }> = {
  'ros-op-a-man-b': { home: A, own: { role: 'operative', operativeMode: true }, here: 'manager', may: true },
  'ros-op-a-adm-b': { home: A, own: { role: 'operative', operativeMode: true }, here: 'admin', may: true },
  'ros-man-a-man-b': { home: A, own: { role: 'manager', manager: true }, here: 'manager', may: true },
  'ros-off-a-man-b': { home: A, own: { role: 'manager', manager: true, isActive: false }, here: 'manager', may: true },
  'ros-man-a-op-b': { home: A, own: { role: 'manager', manager: true }, here: 'operative', may: false },
  'ros-adm-a-op-b': { home: A, own: { role: 'admin', adminAccess: true, isSuperAdmin: true }, here: 'operative', may: false },
  'ros-man-a-off-b': { home: A, own: { role: 'manager', manager: true }, here: 'manager', membership: { accountActive: false }, may: false },
  'ros-man-a-not-b': { home: A, own: { role: 'manager', manager: true }, here: null, may: false },
  'ros-man-b': { home: B, own: { role: 'manager', manager: true }, here: 'manager', may: true },
  'ros-both-b': { home: B, own: { role: 'operative', operativeMode: true, adminAccess: true }, here: 'admin', may: true },
  'ros-op-b': { home: B, own: { role: 'operative', operativeMode: true }, here: 'operative', may: false },
  'ros-off-b': { home: B, own: { role: 'manager', manager: true, isActive: false }, here: 'manager', may: false },
}
const line = { assignedManagerUserIds: Object.keys(PEOPLE), assignedManagerUserId: Object.keys(PEOPLE)[0], hasNoLineManager: false }
/** Two operatives of B with all of them as line managers: one whose own company is B, one whose own company is A. */
const SUBJECTS = { 'ros-wes': B, 'ros-vic': A }
const NO_LINE = 'ros-pat'
const file = (id: string) => payeClaimEvidencePath({ organizationId: B, userId: id, unixMs: Date.UTC(2026, 11, 8, 9), extension: 'pdf' })!

let env: RulesTestEnvironment
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-rules',
    firestore: { rules: readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync(process.env.STORAGE_RULES_FILE || path.join(root, 'storage.rules'), 'utf8'), host: '127.0.0.1', port: 9199 },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const batch = writeBatch(db)
    const members: Record<string, string> = { 'ros-wes': 'operative', 'ros-vic': 'operative', [NO_LINE]: 'operative' }
    for (const [id, row] of Object.entries(PEOPLE)) {
      batch.set(doc(db, 'users', id), { email: `${id}@test.com`, organizationId: row.home, isActive: true, ...row.own })
      if (row.here) members[id] = row.here
      if (row.home === A && row.here) batch.set(doc(db, 'users', id, 'orgMemberships', B), { organizationId: B, role: row.here, accountActive: true, ...row.membership })
    }
    for (const [id, home] of Object.entries(SUBJECTS)) batch.set(doc(db, 'users', id), { email: `${id}@test.com`, organizationId: home, role: 'operative', operativeMode: true, ...(home === B ? line : {}) })
    batch.set(doc(db, 'users', NO_LINE), { email: `${NO_LINE}@test.com`, organizationId: B, role: 'operative', operativeMode: true })
    batch.set(doc(db, 'organizations', B, 'memberLineManagers', 'ros-vic'), line)
    batch.set(doc(db, 'organizations', A), { name: 'Alpha', members: {}, creatorUserId: 'ros-founder-a' })
    batch.set(doc(db, 'organizations', B), { name: 'Beta', members, creatorUserId: 'ros-founder-b' })
    await batch.commit()
    for (const id of [...Object.keys(SUBJECTS), NO_LINE]) await uploadBytes(ref(ctx.storage(), file(id)), new Uint8Array(64), { contentType: 'application/pdf' })
  })
})
test.after(async () => env?.cleanup())
const read = (id: string, subject: string) => getBytes(ref(env.authenticatedContext(id, { email: `${id}@test.com`, email_verified: true }).storage(), file(subject)))

test('claim evidence: the role in the open company decides who reads it as a line manager', async () => {
  for (const [id, row] of Object.entries(PEOPLE)) for (const subject of Object.keys(SUBJECTS)) {
    await (row.may ? assertSucceeds(read(id, subject)) : assertFails(read(id, subject))).catch((error) => assert.fail(`${id}, ${subject}: ${(error as Error).message}`))
  }
})

test('claim evidence of somebody they are not the line manager of: admins of the company and the person only', async () => {
  for (const id of ['ros-op-a-adm-b', 'ros-both-b', NO_LINE]) await assertSucceeds(read(id, NO_LINE))
  for (const id of ['ros-op-a-man-b', 'ros-man-a-man-b', 'ros-man-b', 'ros-adm-a-op-b', 'ros-man-a-not-b', 'ros-wes']) await assertFails(read(id, NO_LINE))
})
