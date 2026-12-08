/**
 * Owner decision 8 Dec 2026 (rulebook 1.114.0, §26, §16): a company's creator (`creatorUserId`) who is not listed in
 * its `members` map may upload site audit photos (project and personal) and claim evidence, as Firestore already lets
 * them write those documents since 1.110.0 (`payeClaimOwnerWriter`: claim 'c', billing open). Storage `orgMember`
 * now counts the creator as the claims' 'c' does (`authClaimsForPerson`: members entry or creator, membership not
 * deactivated). Nothing else widens: an outsider, a creator of another company, a deactivated membership and a lapsed
 * company are still refused, and the creator is still not staff (variation evidence stays refused).
 *
 *   firebase emulators:exec --only firestore,storage --project demo-project-planner-rules "tsx --test tests/creatorStorageUpload.rules.test.ts"
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, setDoc } from 'firebase/firestore'
import { getBytes, ref, uploadBytes } from 'firebase/storage'
import { siteAuditPhotoObjectPath } from '../lib/canonical/personalSiteAudits.ts'
import { payeClaimEvidencePath } from '../lib/canonical/claimEvidence.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORG = 'CSU-Raccord'
const OTHER = 'CSU-Other'
const LAPSED = 'CSU-Lapsed'
const ADMIN = 'csu-admin'
/** Creator of ORG, not in its members map, home company OTHER. */
const CREATOR = 'csu-creator'
/** Creator of ORG2 only (not in its members), home company OTHER where they are not listed either. */
const CREATOR2 = 'csu-creator-two'
const ORG2 = 'CSU-Second'
/** Creator of DEACT_ORG, not in members, whose membership there is deactivated. */
const CREATOR_DEACT = 'csu-creator-deactivated'
const DEACT_ORG = 'CSU-Deactivated'
/** Creator of LAPSED, not in members, billing closed. */
const CREATOR_LAPSED = 'csu-creator-lapsed'
const OUTSIDER = 'csu-outsider'
const OTHER_ADMIN = 'csu-other-admin'
const CREATED_MS = Date.UTC(2026, 11, 8, 9, 0, 0)

let env: RulesTestEnvironment
let seq = 0

function put(uid: string, objectPath: string, contentType = 'image/jpeg') {
  const storage = env.authenticatedContext(uid, { email: `${uid}@test.com`, email_verified: true }).storage()
  return uploadBytes(ref(storage, objectPath), new Uint8Array(256), { contentType })
}

function read(uid: string, objectPath: string) {
  const storage = env.authenticatedContext(uid, { email: `${uid}@test.com`, email_verified: true }).storage()
  return getBytes(ref(storage, objectPath))
}

function projectPhoto(orgId: string, uid: string): string {
  return siteAuditPhotoObjectPath({ kind: 'project', organizationId: orgId, userId: uid, auditId: 'audit-1', createdAtMs: CREATED_MS, index: seq++, extension: 'jpg' })!
}

function personalPhoto(orgId: string, uid: string): string {
  return siteAuditPhotoObjectPath({ kind: 'personal', organizationId: orgId, userId: uid, auditId: 'audit-p', createdAtMs: CREATED_MS, index: seq++, extension: 'jpg' })!
}

function claimEvidence(orgId: string, uid: string, extension = 'pdf'): string {
  return payeClaimEvidencePath({ organizationId: orgId, userId: uid, unixMs: CREATED_MS + seq++, extension })!
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-project-planner-rules',
    firestore: { rules: readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync(path.join(root, 'storage.rules'), 'utf8'), host: '127.0.0.1', port: 9199 },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'organizations', ORG), { name: 'Raccord', members: { [ADMIN]: 'admin' }, creatorUserId: CREATOR })
    await setDoc(doc(db, 'organizations', OTHER), { name: 'Other', members: { [CREATOR]: 'admin', [OTHER_ADMIN]: 'admin' }, creatorUserId: OTHER_ADMIN })
    await setDoc(doc(db, 'organizations', ORG2), { name: 'Second', members: { [ADMIN]: 'admin' }, creatorUserId: CREATOR2 })
    await setDoc(doc(db, 'organizations', DEACT_ORG), { name: 'Deactivated', members: { [ADMIN]: 'admin' }, creatorUserId: CREATOR_DEACT })
    await setDoc(doc(db, 'organizations', LAPSED), { name: 'Lapsed', members: { [ADMIN]: 'admin' }, creatorUserId: CREATOR_LAPSED, billing: { accessOpen: false } })
    await setDoc(doc(db, 'users', ADMIN), { email: `${ADMIN}@test.com`, organizationId: ORG, role: 'admin', adminAccess: true })
    await setDoc(doc(db, 'users', CREATOR), { email: `${CREATOR}@test.com`, organizationId: OTHER, role: 'admin', adminAccess: true, isSuperAdmin: true })
    await setDoc(doc(db, 'users', CREATOR2), { email: `${CREATOR2}@test.com`, organizationId: OTHER, role: 'operative', operativeMode: true })
    await setDoc(doc(db, 'users', CREATOR_DEACT), { email: `${CREATOR_DEACT}@test.com`, organizationId: OTHER, role: 'admin' })
    await setDoc(doc(db, 'users', CREATOR_DEACT, 'orgMemberships', DEACT_ORG), { accountActive: false })
    await setDoc(doc(db, 'users', CREATOR_LAPSED), { email: `${CREATOR_LAPSED}@test.com`, organizationId: OTHER, role: 'admin' })
    await setDoc(doc(db, 'users', OUTSIDER), { email: `${OUTSIDER}@test.com`, organizationId: OTHER, role: 'admin', adminAccess: true })
    await setDoc(doc(db, 'users', OTHER_ADMIN), { email: `${OTHER_ADMIN}@test.com`, organizationId: OTHER, role: 'admin', adminAccess: true })
  })
})

test.after(async () => {
  await env?.cleanup()
})

test('1.114.0 a creator not in members uploads project and personal site audit photos and reads them back', async () => {
  const project = projectPhoto(ORG, CREATOR)
  const personal = personalPhoto(ORG, CREATOR)
  await assertSucceeds(put(CREATOR, project))
  await assertSucceeds(put(CREATOR, personal))
  await assertSucceeds(read(CREATOR, project))
  await assertSucceeds(read(CREATOR, personal))
})

test('1.114.0 a creator not in members uploads claim evidence (photo and PDF, incl. a frozen personal audit copy) and reads it', async () => {
  const pdf = claimEvidence(ORG, CREATOR, 'pdf')
  await assertSucceeds(put(CREATOR, pdf, 'application/pdf'))
  await assertSucceeds(put(CREATOR, claimEvidence(ORG, CREATOR, 'jpg'), 'image/jpeg'))
  await assertSucceeds(read(CREATOR, pdf))
})

test('1.114.0 a creator whose home company does not list them either is included the same way', async () => {
  await assertSucceeds(put(CREATOR2, projectPhoto(ORG2, CREATOR2)))
  await assertSucceeds(put(CREATOR2, personalPhoto(ORG2, CREATOR2)))
  await assertSucceeds(put(CREATOR2, claimEvidence(ORG2, CREATOR2), 'application/pdf'))
})

test('1.114.0 size and type checks still apply to the creator', async () => {
  await assertFails(put(CREATOR, claimEvidence(ORG, CREATOR, 'svg'), 'image/svg+xml'))
  await assertFails(put(CREATOR, personalPhoto(ORG, CREATOR), 'application/pdf'))
  const storage = env.authenticatedContext(CREATOR, { email: `${CREATOR}@test.com`, email_verified: true }).storage()
  await assertFails(uploadBytes(ref(storage, projectPhoto(ORG, CREATOR)), new Uint8Array(10 * 1024 * 1024 + 1), { contentType: 'image/jpeg' }))
})

test('1.114.0 the creator writes only their own personal and claim folders, and is not staff', async () => {
  await assertFails(put(CREATOR, personalPhoto(ORG, ADMIN)))
  await assertFails(put(CREATOR, claimEvidence(ORG, ADMIN), 'application/pdf'))
  await assertFails(put(CREATOR, `organizations/${ORG}/healthSafety/job-1/variations/${CREATOR}_${CREATED_MS}.pdf`, 'application/pdf'))
  await assertFails(put(CREATOR, `organizations/${ORG}/compliance/${CREATOR}_${CREATED_MS}.pdf`, 'application/pdf'))
})

test('1.114.0 an outsider and an admin of another company are refused', async () => {
  for (const uid of [OUTSIDER, OTHER_ADMIN]) {
    await assertFails(put(uid, projectPhoto(ORG, uid)))
    await assertFails(put(uid, personalPhoto(ORG, uid)))
    await assertFails(put(uid, claimEvidence(ORG, uid), 'application/pdf'))
  }
})

test('1.114.0 being creator of one company gives nothing in another company', async () => {
  // CREATOR2 created ORG2 (allowed above) and is nothing in ORG; CREATOR created ORG and is nothing in ORG2.
  await assertFails(put(CREATOR2, projectPhoto(ORG, CREATOR2)))
  await assertFails(put(CREATOR2, personalPhoto(ORG, CREATOR2)))
  await assertFails(put(CREATOR2, claimEvidence(ORG, CREATOR2), 'application/pdf'))
  await assertFails(put(CREATOR, projectPhoto(ORG2, CREATOR)))
  await assertFails(put(CREATOR, claimEvidence(ORG2, CREATOR), 'application/pdf'))
})

test('1.114.0 a creator whose membership there is deactivated is refused', async () => {
  await assertFails(put(CREATOR_DEACT, projectPhoto(DEACT_ORG, CREATOR_DEACT)))
  await assertFails(put(CREATOR_DEACT, personalPhoto(DEACT_ORG, CREATOR_DEACT)))
  await assertFails(put(CREATOR_DEACT, claimEvidence(DEACT_ORG, CREATOR_DEACT), 'application/pdf'))
})

test('1.114.0 a creator of a lapsed company is refused (billing closed, as Firestore orgBillingOpen)', async () => {
  await assertFails(put(CREATOR_LAPSED, projectPhoto(LAPSED, CREATOR_LAPSED)))
  await assertFails(put(CREATOR_LAPSED, personalPhoto(LAPSED, CREATOR_LAPSED)))
  await assertFails(put(CREATOR_LAPSED, claimEvidence(LAPSED, CREATOR_LAPSED), 'application/pdf'))
})
