'use strict'

/**
 * The clean-up of old records against the Firestore emulator (expiredRecords.js). Not part of CI or `npm test`: it needs
 * a running emulator and `firebase-admin` (`npm ci` in functions/).
 *
 * Run:
 *   firebase emulators:start --only firestore          # or: java -jar cloud-firestore-emulator-*.jar --port 8080
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test functions/expiredRecords.emulator.test.js
 *
 * The store is the real one (`createAdminExpiredRecordsStore`): its queries, counts and conditional deletes run here.
 * Firestore's own time of a document cannot be set, so the test moves the clock of the run instead: the records are
 * stored today and the run believes it is 14 months later.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { initializeApp } = require('firebase-admin/app')
const { getFirestore, Timestamp } = require('firebase-admin/firestore')
const { EXPIRED_RECORD_TARGETS, PAGE_SIZE, createAdminExpiredRecordsStore, deleteExpiredRecords } = require('./expiredRecords')

const HOST = process.env.FIRESTORE_EMULATOR_HOST
const PROJECT = 'demo-expired-records'
const DAY = 86400000
const skip = !HOST && 'FIRESTORE_EMULATOR_HOST is not set'

async function freshDb() {
  const db = getFirestore(initializeApp({ projectId: PROJECT }, `expired-${Date.now()}-${Math.random()}`))
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  return db
}

async function everyPath(db) {
  const out = []
  for (const collection of await db.listCollections()) for (const row of (await collection.get()).docs) out.push(row.ref.path)
  for (const path of ['organizations/ORG/productEvents', 'organizations/ORG/adminJobs']) for (const row of (await db.collection(path).get()).docs) out.push(row.ref.path)
  return out.sort()
}

test('on the emulator: switch off deletes nothing; on deletes only the listed old records; a second run does nothing', { skip }, async () => {
  const db = await freshDb()
  const today = Date.now()
  const later = today + 430 * DAY // over 14 calendar months from now
  const ts = (ms) => Timestamp.fromMillis(ms)
  const seed = {
    'productEvents/old': { userId: 'U1', createdAt: ts(today) },
    'productEvents/recent': { userId: 'U1', createdAt: ts(later - 30 * DAY) },
    'productEvents/no-time': { userId: 'U1' },
    'productEvents/text-time': { userId: 'U1', createdAt: '2020-01-01T00:00:00Z' },
    'productEvents/future': { userId: 'U1', createdAt: ts(later + 400 * DAY) },
    'productSessions/old': { userId: 'U1', startedAt: ts(today), lastActivityAt: ts(today) },
    'productSessions/recent': { userId: 'U1', startedAt: ts(today), lastActivityAt: ts(later - 30 * DAY) },
    'adminJobs/U-DONE': { type: 'accountDelete', status: 'completed', uid: 'U-DONE', email: 'gone@example.com', completedAt: ts(today) },
    'adminJobs/U-NEW': { type: 'accountDelete', status: 'completed', uid: 'U-NEW', email: 'new@example.com', completedAt: ts(later - 30 * DAY) },
    'adminJobs/U-RUNNING': { type: 'accountDelete', status: 'running', uid: 'U-RUNNING', email: 'retry@example.com', createdAt: ts(today) },
    'adminJobs/other': { type: 'somethingElse', status: 'completed', completedAt: ts(today) },
    'adminAuditLog/self': { action: 'accountDelete', actorUid: 'U-DONE', targetUserId: 'U-DONE', at: ts(today), ip: '203.0.113.7' },
    'adminAuditLog/owner': { action: 'organizationMarkTest', actorUid: 'OWNER', requestId: 'r1', phase: 'completed', at: ts(today) },
    'adminAuditLog/owner-same-name': { action: 'accountDelete', actorUid: 'OWNER', targetUserId: 'U9', requestId: 'r2', phase: 'completed', at: ts(today) },
    // Never on the list: people, companies, the same names inside a company, legal acceptance, billing.
    'users/U1': { email: 'u1@example.com', lastSeenAt: ts(today), createdAt: ts(today) },
    'organizations/ORG': { name: 'Alpha Ltd', createdAt: ts(today) },
    'organizations/ORG/productEvents/x': { createdAt: ts(today) },
    'organizations/ORG/adminJobs/x': { type: 'accountDelete', status: 'completed', completedAt: ts(today) },
    'erasedOrganizations/GONE': { erasedAt: ts(today), name: 'Beta Ltd', status: 'erased' },
    'stripeEvents/evt': { type: 'invoice.paid', createdAt: ts(today) },
  }
  for (const [path, data] of Object.entries(seed)) await db.doc(path).set(data)
  const all = await everyPath(db)
  const store = createAdminExpiredRecordsStore(db)
  const gone = ['adminAuditLog/self', 'adminJobs/U-DONE', 'productEvents/old', 'productSessions/old']

  for (const value of [undefined, false, 'true']) {
    if (value !== undefined) await db.doc('platformConfig/app').set({ expiredRecordDeletionEnabled: value })
    const report = await deleteExpiredRecords({ store, now: later })
    assert.equal(report.dryRun, true)
    assert.deepEqual(Object.values(report.collections).map((row) => [row.due, row.deleted, row.failed]), [[1, 0, false], [1, 0, false], [1, 0, false], [1, 0, false], [0, 0, false]])
    assert.equal(report.collections.productEvents.withoutTime, 3)
    assert.deepEqual((await everyPath(db)).filter((path) => path !== 'platformConfig/app'), all)
  }

  await db.doc('platformConfig/app').set({ expiredRecordDeletionEnabled: true })
  // The run of today itself: everything is new to Firestore, so nothing goes.
  assert.ok(Object.values((await deleteExpiredRecords({ store })).collections).every((row) => row.deleted === 0 && !row.failed))

  const report = await deleteExpiredRecords({ store, now: later })
  assert.deepEqual(Object.values(report.collections).map((row) => row.deleted), [1, 1, 1, 1, 0])
  assert.deepEqual((await everyPath(db)).filter((path) => path !== 'platformConfig/app'), all.filter((path) => !gone.includes(path)))
  for (const path of Object.keys(seed)) if (!gone.includes(path)) assert.deepEqual((await db.doc(path).get()).data(), seed[path], `${path} untouched`)

  const again = await deleteExpiredRecords({ store, now: later })
  assert.ok(Object.values(again.collections).every((row) => row.due === 0 && row.deleted === 0 && !row.failed))
})

test('on the emulator: a time from a wrong device clock is kept, pages carry on, and a record changed meanwhile stays', { skip }, async () => {
  const db = await freshDb()
  const store = createAdminExpiredRecordsStore(db)
  await db.doc('platformConfig/app').set({ expiredRecordDeletionEnabled: true })
  const batch = db.batch()
  // Same stored time on every row, so the pages have to be told apart by document id.
  for (let n = 0; n < PAGE_SIZE + 20; n += 1) batch.set(db.collection('productEvents').doc(`e${n}`), { userId: 'U1', createdAt: Timestamp.fromMillis(Date.UTC(2020, 0, 1)) })
  await batch.commit()

  // The browser said 2020, Firestore says today: kept.
  const now = await deleteExpiredRecords({ store })
  assert.deepEqual([now.collections.productEvents.read, now.collections.productEvents.keptNewer, now.collections.productEvents.deleted], [PAGE_SIZE + 20, PAGE_SIZE + 20, 0])

  // 14 months later, but one record is written between the read and the delete: that page is refused as a whole.
  const later = Date.now() + 430 * DAY
  const events = EXPIRED_RECORD_TARGETS.find((row) => row.collection === 'productEvents')
  const rows = await store.page(events, { cutoffMs: later, after: null, limit: 5 })
  await rows[2].snapshot.ref.update({ userId: 'deleted-user' })
  await assert.rejects(store.deleteUnchanged(rows))
  assert.equal((await db.collection('productEvents').count().get()).data().count, PAGE_SIZE + 20)

  const report = await deleteExpiredRecords({ store, now: later })
  assert.equal(report.collections.productEvents.deleted, PAGE_SIZE + 20)
  assert.equal((await db.collection('productEvents').count().get()).data().count, 0)
})

test('on the emulator: member details of a deleted person go, in every company and over several pages; everybody else keeps theirs', { skip }, async () => {
  const db = await freshDb()
  const store = createAdminExpiredRecordsStore(db)
  const batch = db.batch()
  for (let n = 0; n < PAGE_SIZE + 20; n += 1) batch.set(db.doc(`organizations/A/memberDetails/p${n}`), { mobileNumber: '1' })
  // p0 is there; EMPTY's document has no field at all, and is there too.
  for (const [path, data] of Object.entries({
    'users/p0': { email: 'p0@example.com', organizationId: 'HOME' },
    'users/EMPTY': {},
    'organizations/B/memberDetails/p0': { mobileNumber: '2' },
    'organizations/B/memberDetails/p1': { mobileNumber: '2' },
    'organizations/B/memberDetails/EMPTY': { mobileNumber: '2' },
    'users/p1/memberDetails/p1': { note: 'not a company record' },
    'organizations/B/memberNames/p1': { name: 'P One' },
  })) batch.set(db.doc(path), data)
  await batch.commit()
  const left = async () => (await db.collectionGroup('memberDetails').get()).docs.map((row) => row.ref.path).sort()
  const all = await left()
  const counts = { read: PAGE_SIZE + 24, due: PAGE_SIZE + 20, deleted: 0, kept: 3, leftOut: 1, limitReached: false, failed: false }
  assert.deepEqual((await deleteExpiredRecords({ store })).collections.memberDetails, counts)
  assert.deepEqual(await left(), all)

  await db.doc('platformConfig/app').set({ expiredRecordDeletionEnabled: true })
  assert.deepEqual((await deleteExpiredRecords({ store })).collections.memberDetails, { ...counts, deleted: PAGE_SIZE + 20 })
  assert.deepEqual(await left(), ['organizations/A/memberDetails/p0', 'organizations/B/memberDetails/EMPTY', 'organizations/B/memberDetails/p0', 'users/p1/memberDetails/p1'])
  assert.ok((await db.doc('organizations/B/memberNames/p1').get()).exists)
  assert.equal((await deleteExpiredRecords({ store })).collections.memberDetails.due, 0)
})
