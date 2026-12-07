/**
 * Owner report 7 Dec: a personal site audit ("Site Temps", 4 of 4 photos uploaded) was refused with "Photos uploaded,
 * but the audit was not saved: Missing or insufficient permissions", and every Retry failed the same way, while a
 * project audit saved the same day.
 *
 * Cause: before writing, the web outbox asks the server whether the audit is saved already (`savedAlready` in
 * `lib/siteAudit/siteAuditSender.ts`). For a personal audit that was a plain get of
 * `organizations/{orgId}/personalSiteAudits/{id}`, and the read rule is owner only through
 * `resource.data.ownerUserId` — for an audit not saved yet `resource` is null, so the get is refused for every person
 * and the save never runs. The project collection's read rule does not look at `resource`, so project audits saved.
 *
 * These tests reproduce the refused read, lock the owner query the web app now uses, and run the exact create and
 * Retry for every kind of person: Super Admin, admin, manager with and without switches, operative, a member whose
 * home company is another one, the creator of a company not listed in its members, a ghost (no sign-in, so only "nobody
 * writes for it") and an outsider — for personal and project audits.
 *
 *   firebase emulators:exec --only firestore --project demo-project-planner-rules "tsx --test tests/personalSiteAuditSave.rules.test.ts"
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  Timestamp,
  where,
  type Firestore,
} from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { personalSiteAuditWriteFields, siteAuditPhotoObjectPath } from '../lib/canonical/personalSiteAudits.ts'
import { writeMetadataFields } from '../lib/canonical/writeMetadata.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
const ORG = 'PSA-Raccord'
const OTHER = 'PSA-Other'
const SUPER = 'psa-super'
const ADMIN = 'psa-admin'
const MGR_SW = 'psa-mgr-switches'
const MGR = 'psa-mgr-plain'
const OP = 'psa-operative'
const GUEST = 'psa-guest'
const CREATOR = 'psa-creator'
const GHOST = 'psa-ghost'
const OUTSIDER = 'psa-outsider'
const DEACTIVATED = 'psa-deactivated-visitor'
const LAPSED_ORG = 'PSA-Lapsed'
const LAPSED_ADMIN = 'psa-lapsed-admin'
/** Everyone who belongs to the company and signs in: each must save a personal and a project audit. */
const WRITERS = [SUPER, ADMIN, MGR_SW, MGR, OP, GUEST, CREATOR]
const CREATED_MS = Date.UTC(2026, 11, 7, 9, 0, 0)
let env: RulesTestEnvironment

const email = (uid: string) => `${uid}@test.com`

async function db(uid: string): Promise<Firestore> {
  return (await claimsContext(env, uid, { email: email(uid), email_verified: true })).firestore() as unknown as Firestore
}

/** The document `savePersonalSiteAudit` writes (`personalSiteAuditWriteFields` + createdAt + write metadata). */
function personalPayload(uid: string, auditId: string): Record<string, unknown> {
  const items = [0, 1, 2, 3].map((index) => ({
    id: `item-${index + 1}`,
    title: `Temp ${index + 1}`,
    location: index === 0 ? 'Level 2' : '',
    comments: '',
    imagePath: siteAuditPhotoObjectPath({
      kind: 'personal',
      organizationId: ORG,
      userId: uid,
      auditId,
      createdAtMs: CREATED_MS,
      index,
      extension: 'jpg',
    }) as string,
    takenAtMs: CREATED_MS,
  }))
  const fields = personalSiteAuditWriteFields({
    ownerUserId: uid,
    organizationId: ORG,
    draft: { jobNumber: '', jobName: 'Site Temps', type: 'General', customTitle: '', date: '2026-12-07', authorName: 'Farnie Nel', items },
  })
  assert.ok(fields, 'the rulebook accepts the draft')
  // createdAt as the web outbox writes it since 1.110.1: the audit's own created time.
  return { ...fields, createdAt: Timestamp.fromMillis(CREATED_MS), ...writeMetadataFields(uid, 'web'), updatedAt: serverTimestamp() }
}

/** An expense the person files for themself (as `tests/payeClaims.rules.test.ts`), evidence in their claim folder. */
function expensePayload(uid: string, org = ORG): Record<string, unknown> {
  return {
    userId: uid, title: 'Fuel', details: '', jobNumber: 'J-1', date: '2026-12-07', amount: 12.5, currency: 'GBP', createdBy: uid,
    evidence: [{ path: `organizations/${org}/payeClaims/${uid}/${uid}_1.jpg`, name: 'r', kind: 'photo' }],
  }
}

/** The project audit document's shape (`siteAuditStore.saveAudit`): the rule checks membership only. */
function projectPayload(uid: string, auditId: string): Record<string, unknown> {
  return {
    id: auditId,
    organizationId: ORG,
    projectId: 'C1095',
    projectJobNumber: 'C1095',
    projectName: '2 Union Street Northampton',
    type: 'Validation Report',
    authorName: 'Farnie Nel',
    date: new Date(CREATED_MS),
    createdByUserId: uid,
    visibleToOperatives: true,
    items: [{ id: 'i1', title: 'Riser', imageURL: 'https://firebasestorage.googleapis.com/v0/b/demo/o/x.jpg?alt=media' }],
    ...writeMetadataFields(uid, 'web'),
    updatedAt: serverTimestamp(),
  }
}

/** The outbox's "saved already?" check for a personal audit as the web app now asks it (the owner's query). */
function ownerQuery(d: Firestore, uid: string, auditId: string) {
  return query(
    collection(d, 'organizations', ORG, 'personalSiteAudits'),
    where('ownerUserId', '==', uid),
    orderBy(documentId()),
    startAt(auditId),
    limit(1)
  )
}

async function savedByOwnerQuery(d: Firestore, uid: string, auditId: string): Promise<boolean> {
  const snap = await assertSucceeds(getDocsFromServer(ownerQuery(d, uid, auditId)))
  return snap.docs.some((row) => row.id === auditId)
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-personal-audit-save-${Date.now()}`,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.RULES_PORT ?? 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    const billing = { status: 'active', accessOpen: true }
    await setDoc(doc(d, 'organizations', ORG), {
      name: 'Raccord MEP',
      creatorUserId: CREATOR,
      members: { [SUPER]: 'admin', [ADMIN]: 'admin', [MGR_SW]: 'manager', [MGR]: 'manager', [OP]: 'operative', [GUEST]: 'manager' },
      billing,
    })
    await setDoc(doc(d, 'organizations', OTHER), { name: 'Other Co', creatorUserId: GUEST, members: { [GUEST]: 'admin', [CREATOR]: 'admin' }, billing })
    const base = (uid: string, org = ORG) => ({ isActive: true, passwordSet: true, organizationId: org, email: email(uid), firstName: uid, surname: 'Test' })
    await setDoc(doc(d, 'users', SUPER), { ...base(SUPER), role: 'admin', isSuperAdmin: true, adminAccess: true })
    await setDoc(doc(d, 'users', ADMIN), { ...base(ADMIN), role: 'admin', adminAccess: true })
    await setDoc(doc(d, 'users', MGR_SW), { ...base(MGR_SW), role: 'manager', manager: true, operatives: true, projects: true, smallWorks: true, siteAudit: true })
    await setDoc(doc(d, 'users', MGR), { ...base(MGR), role: 'manager', manager: true })
    await setDoc(doc(d, 'users', OP), { ...base(OP), role: 'operative', operativeMode: true })
    // Home company is another one; listed here as a manager.
    await setDoc(doc(d, 'users', GUEST), { ...base(GUEST, OTHER), role: 'admin', adminAccess: true })
    await setDoc(doc(d, 'users', GUEST, 'orgMemberships', ORG), { role: 'manager', isActive: true, permissions: { manager: true } })
    // Created Raccord MEP, home company is another one, not in Raccord's members map.
    await setDoc(doc(d, 'users', CREATOR), { ...base(CREATOR, OTHER), role: 'admin', adminAccess: true, isSuperAdmin: true })
    await setDoc(doc(d, 'users', GHOST), { organizationId: ORG, ghost: true, passwordSet: false, isActive: true, role: 'operative', operativeMode: true, firstName: 'Ghost', surname: 'Op' })
    await setDoc(doc(d, 'users', OUTSIDER), { ...base(OUTSIDER, OTHER), role: 'admin', adminAccess: true })
    // Home company is another one; listed here, but this membership is deactivated.
    await setDoc(doc(d, 'organizations', ORG), { members: { [DEACTIVATED]: 'manager' } }, { merge: true })
    await setDoc(doc(d, 'users', DEACTIVATED), { ...base(DEACTIVATED, OTHER), role: 'manager', manager: true })
    await setDoc(doc(d, 'users', DEACTIVATED, 'orgMemberships', ORG), { role: 'manager', accountActive: false, permissions: { manager: true } })
    // A company whose billing has lapsed: its own admin, home there.
    await setDoc(doc(d, 'organizations', LAPSED_ORG), { name: 'Lapsed Co', creatorUserId: LAPSED_ADMIN, members: { [LAPSED_ADMIN]: 'admin' }, billing: { status: 'canceled', accessOpen: false } })
    await setDoc(doc(d, 'users', LAPSED_ADMIN), { ...base(LAPSED_ADMIN, LAPSED_ORG), role: 'admin', adminAccess: true, isSuperAdmin: true })
  })
})

test.after(async () => {
  await env.cleanup()
})

test('reproduction: the old "saved already?" get of an unsaved personal audit is answered for its owner', async () => {
  // Before rulebook 1.110.0 this get was refused ("Missing or insufficient permissions") for every person, so the
  // outbox never reached the save. The rules now answer "not there" to a member; the web app also no longer asks it.
  await assertSucceeds(getDocFromServer(doc(await db(SUPER), 'organizations', ORG, 'personalSiteAudits', 'never-saved-super')))
  await assertFails(getDocFromServer(doc(await db(OUTSIDER), 'organizations', ORG, 'personalSiteAudits', 'never-saved-outsider')))
})

for (const uid of WRITERS) {
  test(`personal audit, ${uid}: check, create, Retry`, async () => {
    const d = await db(uid)
    const auditId = `personal-${uid}`
    const ref = doc(d, 'organizations', ORG, 'personalSiteAudits', auditId)
    // The outbox check before the save (owner query; also the plain get on the new rules).
    assert.equal(await savedByOwnerQuery(d, uid, auditId), false)
    assert.equal((await assertSucceeds(getDocFromServer(ref))).exists(), false)
    // Create (the payload the web and iOS apps write).
    await assertSucceeds(setDoc(ref, personalPayload(uid, auditId)))
    // Retry after a save that did finish: the check now says saved, so nothing is written again.
    assert.equal(await savedByOwnerQuery(d, uid, auditId), true)
    // A Retry whose check could not answer: the same full payload, with the audit's own created time (as the outbox
    // now writes it), saves again as an update.
    await assertSucceeds(setDoc(ref, personalPayload(uid, auditId)))
    // Still private: nobody else reads it, or writes it under this owner.
    for (const other of WRITERS.filter((x) => x !== uid).slice(0, 2)) {
      await assertFails(getDocFromServer(doc(await db(other), 'organizations', ORG, 'personalSiteAudits', auditId)))
      await assertFails(getDocsFromServer(ownerQuery(await db(other), uid, auditId)))
    }
  })

  test(`project audit, ${uid}: check, create, Retry`, async () => {
    const d = await db(uid)
    const auditId = `project-${uid}`
    const ref = doc(d, 'organizations', ORG, 'siteAudits', auditId)
    assert.equal((await assertSucceeds(getDocFromServer(ref))).exists(), false)
    await assertSucceeds(setDoc(ref, projectPayload(uid, auditId)))
    assert.equal((await assertSucceeds(getDocFromServer(ref))).exists(), true)
    await assertSucceeds(setDoc(ref, projectPayload(uid, auditId), { merge: true }))
  })
}

test('nobody writes a personal audit for someone else (a ghost has no sign-in; another person cannot file one for it)', async () => {
  await assertFails(setDoc(doc(await db(SUPER), 'organizations', ORG, 'personalSiteAudits', 'for-ghost'), personalPayload(GHOST, 'for-ghost')))
  await assertFails(setDoc(doc(await db(MGR_SW), 'organizations', ORG, 'personalSiteAudits', 'for-op'), personalPayload(OP, 'for-op')))
})

test('an outsider (another company only) saves neither kind of audit here', async () => {
  const d = await db(OUTSIDER)
  await assertFails(getDocsFromServer(ownerQuery(d, OUTSIDER, 'out-1')))
  await assertFails(setDoc(doc(d, 'organizations', ORG, 'personalSiteAudits', 'out-1'), personalPayload(OUTSIDER, 'out-1')))
  await assertFails(setDoc(doc(d, 'organizations', ORG, 'siteAudits', 'out-2'), projectPayload(OUTSIDER, 'out-2')))
})

test('the owner list query still only returns the owner\'s audits; a list without the owner filter is refused', async () => {
  await assertSucceeds(getDocsFromServer(query(collection(await db(OP), 'organizations', ORG, 'personalSiteAudits'), where('ownerUserId', '==', OP))))
  await assertFails(getDocsFromServer(collection(await db(SUPER), 'organizations', ORG, 'personalSiteAudits')))
})

test('a deactivated membership here (home company elsewhere) saves no personal audit and no expense', async () => {
  const d = await db(DEACTIVATED)
  await assertFails(setDoc(doc(d, 'organizations', ORG, 'personalSiteAudits', 'deact-1'), personalPayload(DEACTIVATED, 'deact-1')))
  await assertFails(setDoc(doc(d, 'organizations', ORG, 'expenseItems', 'deact-x'), expensePayload(DEACTIVATED)))
  await assertFails(getDocFromServer(doc(d, 'organizations', ORG, 'personalSiteAudits', 'deact-missing')))
})

test('a company whose billing has lapsed: even its Super Admin saves no personal audit and no expense there', async () => {
  const d = await db(LAPSED_ADMIN)
  const personal = { ...personalPayload(LAPSED_ADMIN, 'lapsed-1'), items: [] as unknown[] }
  // Photos filed under the lapsed company, so the payload is otherwise valid there.
  personal.items = (personalPayload(LAPSED_ADMIN, 'lapsed-1').items as Array<Record<string, unknown>>).map((item) => ({
    ...item,
    imagePath: String(item.imagePath).replace(`organizations/${ORG}/`, `organizations/${LAPSED_ORG}/`),
  }))
  await assertFails(setDoc(doc(d, 'organizations', LAPSED_ORG, 'personalSiteAudits', 'lapsed-1'), personal))
  await assertFails(setDoc(doc(d, 'organizations', LAPSED_ORG, 'expenseItems', 'lapsed-x'), expensePayload(LAPSED_ADMIN, LAPSED_ORG)))
  await assertFails(getDocFromServer(doc(d, 'organizations', LAPSED_ORG, 'personalSiteAudits', 'lapsed-missing')))
})

test('controls: an active member and the company creator not listed in members save their own expense here', async () => {
  await assertSucceeds(setDoc(doc(await db(OP), 'organizations', ORG, 'expenseItems', 'op-x'), expensePayload(OP)))
  await assertSucceeds(setDoc(doc(await db(CREATOR), 'organizations', ORG, 'expenseItems', 'creator-x'), expensePayload(CREATOR)))
})
