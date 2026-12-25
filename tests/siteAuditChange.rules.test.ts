/**
 * Rulebook 1.183.0 (P701, P702): who may hide a job's site audit from operatives, change a saved one, and that nobody
 * deletes one. The website and the phones hide the buttons (`canSetSiteAuditVisibility`, `canEditSiteAudit`); these are
 * the same limits on the server, for somebody who writes without the app. The writes are the ones the website and the
 * iPhone make, an older iPhone's included.
 *
 *   firebase emulators:exec --only firestore --project demo-project-planner-rules "tsx --test tests/siteAuditChange.rules.test.ts"
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { assertLogicalDeny, assertSucceedsWithinBudget as assertSucceeds } from './rulesAssert.ts'
import { writeMetadataFields } from '../lib/canonical/writeMetadata.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
const ORG = 'org-1'
const OTHER = 'org-2'
/** Each person's id says who they are here. An account with no flags at all is a manager (`permissionLevelOf`). */
const STAFF = ['super', 'admin', 'admin-with-operative-flag', 'manager', 'no-flags', 'visiting-manager']
const AUTHOR = 'operative-author'
const OPERATIVE = 'operative-other'
let env: RulesTestEnvironment

async function db(uid: string): Promise<Firestore> {
  return (await claimsContext(env, uid, { email: `${uid}@site.example`, email_verified: true })).firestore() as unknown as Firestore
}
const auditRef = (d: Firestore, id: string, org = ORG) => doc(d, 'organizations', org, 'siteAudits', id)
const audit = (createdByUserId: string | null, visibleToOperatives: unknown = true) => ({
  organizationId: ORG, projectId: 'job-1', projectJobNumber: 'J-1', projectName: 'Block A', type: 'Safety Audit', customTitle: '', authorName: 'Sam Lee',
  date: new Date('2026-12-21T00:00:00Z'), createdAt: new Date('2026-12-21T09:00:00Z'),
  ...(createdByUserId === null ? {} : { createdByUserId }), ...(visibleToOperatives === undefined ? {} : { visibleToOperatives }),
  items: [{ id: 'i-1', title: 'Loose rail', imageURL: 'https://f/one.jpg' }],
})
const meta = (uid: string) => ({ ...writeMetadataFields(uid, 'web'), updatedAt: serverTimestamp() })
/** One saved audit, written without the rules. */
async function saved(id: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'siteAudits', id), data)
  })
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-site-audit-change-${Date.now()}`,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT ?? 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const billing = { status: 'active', accessOpen: true }
    await setDoc(doc(d, 'organizations', ORG), {
      name: 'Company one', creatorUserId: 'super', billing,
      members: { super: 'admin', admin: 'admin', manager: 'manager', 'no-flags': 'member', 'visiting-manager': 'manager', [AUTHOR]: 'operative', [OPERATIVE]: 'operative', 'operative-rejoined': 'operative', 'visiting-operative': 'operative' },
    })
    await setDoc(doc(d, 'organizations', OTHER), { name: 'Company two', creatorUserId: 'outsider', members: { outsider: 'admin', 'visiting-manager': 'admin' }, billing })
    const person = (uid: string, fields: Record<string, unknown>, org = ORG) =>
      setDoc(doc(d, 'users', uid), { isActive: true, passwordSet: true, organizationId: org, email: `${uid}@site.example`, firstName: uid, surname: 'Lee', ...fields })
    await person('super', { role: 'admin', isSuperAdmin: true, adminAccess: true })
    await person('admin', { role: 'admin', adminAccess: true })
    await person('admin-with-operative-flag', { role: 'admin', adminAccess: true, operativeMode: true })
    await person('manager', { role: 'manager', manager: true })
    await person('no-flags', {})
    await person('visiting-manager', { role: 'admin', adminAccess: true }, OTHER)
    await setDoc(doc(d, 'users', 'visiting-manager', 'orgMemberships', ORG), { role: 'manager', isActive: true, permissions: { manager: true } })
    await person('outsider', { role: 'admin', adminAccess: true }, OTHER)
    for (const uid of [AUTHOR, OPERATIVE]) await person(uid, { role: 'operative', operativeMode: true })
    // Their own company is another one: only the account they have now counts here (`canEditSiteAudit`).
    await person('visiting-operative', { role: 'operative', operativeMode: true, formerUserIds: ['old-id'] }, OTHER)
    await setDoc(doc(d, 'users', 'visiting-operative', 'orgMemberships', ORG), { role: 'operative', isActive: true, permissions: { operativeMode: true } })
    await person('operative-rejoined', { role: 'operative', operativeMode: true, formerUserIds: ['old-id'] })
  })
})

test.after(async () => {
  await env.cleanup()
})

test('P701: an admin or a manager saves an audit shown or hidden; an operative only a shown one', async () => {
  for (const uid of STAFF) for (const shown of [true, false]) await assertSucceeds(setDoc(auditRef(await db(uid), `new-${uid}-${shown}`), { ...audit(uid, shown), ...meta(uid) }))
  const d = await db(OPERATIVE)
  await assertSucceeds(setDoc(auditRef(d, 'new-shown'), { ...audit(OPERATIVE), ...meta(OPERATIVE) }))
  await assertSucceeds(setDoc(auditRef(d, 'new-not-said'), { ...audit(OPERATIVE, undefined), ...meta(OPERATIVE) }))
  for (const hidden of [false, 0, 'false', null]) await assertLogicalDeny(setDoc(auditRef(d, `new-hidden-${hidden}`), { ...audit(OPERATIVE, hidden), ...meta(OPERATIVE) }))
})

test('P701: an operative does not hide a saved audit, their own or somebody else\'s', async () => {
  await saved('own', audit(AUTHOR))
  await saved('own-not-said', audit(AUTHOR, undefined))
  const d = await db(AUTHOR)
  for (const id of ['own', 'own-not-said']) for (const hidden of [false, 0, 'false', null]) await assertLogicalDeny(updateDoc(auditRef(d, id), { visibleToOperatives: hidden, ...meta(AUTHOR) }))
  await assertLogicalDeny(updateDoc(auditRef(await db(OPERATIVE), 'own'), { visibleToOperatives: false, ...meta(OPERATIVE) }))
  await assertSucceeds(updateDoc(auditRef(await db('manager'), 'own'), { visibleToOperatives: false, ...meta('manager') }))
})

test('P702: admins, managers and the author change a saved audit; another operative does not', async () => {
  await saved('shared', audit(AUTHOR))
  for (const uid of [...STAFF, AUTHOR]) await assertSucceeds(updateDoc(auditRef(await db(uid), 'shared'), { customTitle: uid, items: [{ id: 'i-1', title: uid }], ...meta(uid) }))
  const other = await db(OPERATIVE)
  await assertLogicalDeny(updateDoc(auditRef(other, 'shared'), { customTitle: 'x', ...meta(OPERATIVE) }))
  await assertLogicalDeny(setDoc(auditRef(other, 'shared'), { ...audit(OPERATIVE), ...meta(OPERATIVE) }))
  await assertLogicalDeny(updateDoc(auditRef(other, 'shared'), { createdByUserId: OPERATIVE, ...meta(OPERATIVE) }))
  await assertLogicalDeny(updateDoc(auditRef(await db('outsider'), 'shared'), { customTitle: 'x', ...meta('outsider') }))
  await assertSucceeds(getDoc(auditRef(other, 'shared')))
})

test('P702: the author under an earlier id; an audit without an author; the author stays the author', async () => {
  await saved('earlier-id', audit('old-id'))
  await assertSucceeds(updateDoc(auditRef(await db('operative-rejoined'), 'earlier-id'), { customTitle: 'x', ...meta('operative-rejoined') }))
  const visiting = await db('visiting-operative')
  await saved('visiting-own', audit('visiting-operative'))
  await assertSucceeds(updateDoc(auditRef(visiting, 'visiting-own'), { customTitle: 'x', ...meta('visiting-operative') }))
  await assertLogicalDeny(updateDoc(auditRef(visiting, 'earlier-id'), { customTitle: 'x', ...meta('visiting-operative') }))
  await saved('no-author', audit(null))
  await saved('blank-author', audit(''))
  for (const id of ['no-author', 'blank-author']) {
    await assertLogicalDeny(updateDoc(auditRef(await db(OPERATIVE), id), { customTitle: 'x', ...meta(OPERATIVE) }))
    await assertSucceeds(updateDoc(auditRef(await db('manager'), id), { customTitle: 'x', ...meta('manager') }))
  }
  await saved('author-stays', audit(AUTHOR))
  await assertLogicalDeny(updateDoc(auditRef(await db(AUTHOR), 'author-stays'), { createdByUserId: OPERATIVE, ...meta(AUTHOR) }))
  await assertLogicalDeny(updateDoc(auditRef(await db(AUTHOR), 'author-stays'), { createdByUserId: deleteField(), ...meta(AUTHOR) }))
})

test('the iPhone\'s and the website\'s own saves go through: a Retry, and a change to a hidden audit by its author', async () => {
  const d = await db(AUTHOR)
  const ref = auditRef(d, 'retry')
  await assertSucceeds(setDoc(ref, { ...audit(AUTHOR), ...meta(AUTHOR) }))
  await assertSucceeds(setDoc(ref, { ...audit(AUTHOR), ...meta(AUTHOR) }, { merge: true }))
  // An older iPhone writes true with every change its author makes; the website leaves what is stored.
  await saved('hidden', audit(AUTHOR, false))
  await assertSucceeds(updateDoc(auditRef(d, 'hidden'), { customTitle: 'website', ...meta(AUTHOR) }))
  await assertSucceeds(updateDoc(auditRef(d, 'hidden'), { customTitle: 'iPhone', visibleToOperatives: true, ...meta(AUTHOR) }))
})

test('P702: nobody deletes a site audit', async () => {
  await saved('kept', audit(AUTHOR))
  for (const uid of [...STAFF, AUTHOR, OPERATIVE, 'outsider']) await assertLogicalDeny(deleteDoc(auditRef(await db(uid), 'kept')))
})
