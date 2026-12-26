'use strict'

/**
 * Daily clean-up of our own old records (owner decision 26 Dec; Privacy Policy "7. Retention").
 *
 * By age it deletes only these, one fixed list (`EXPIRED_RECORD_TARGETS`), each a top-level collection of ours and no
 * company data:
 *   - `productEvents` and `productSessions` (usage of the website, written by lib/analytics/trackEvent.ts) older than
 *     13 calendar months;
 *   - the record that a person deleted their own account, older than 12 calendar months. It is stored in two halves by
 *     lib/account/accountDeleteAdmin.ts: `adminJobs/{uid}` of type `accountDelete` (holds the email address), and one
 *     `adminAuditLog` row with the action `accountDelete` (holds the IP address).
 * And, whatever its age, what a company keeps of a person who is gone (`MEMBER_DETAILS`):
 *   - `organizations/{orgId}/memberDetails/{uid}` (mobile number, photo, trade, leave settings) when `users/{uid}` does not
 *     exist any more. The security rules let nobody write such a record without that document, so a missing one is a
 *     deleted person, never one still to come. Only Firestore's own answer "there is no such document" counts: a read
 *     that fails, or that leaves one person of the page out, ends the collection for the day and deletes nothing of that page.
 * Left out on purpose: every other `adminAuditLog` row (what the platform owner did), an account deletion that has not
 * finished (`status` other than `completed`: the retry reads it), `users/{uid}.lastSeenAt` ("Last active"), the
 * acceptance of the terms (on the users document) and everything about billing.
 *
 * Age: `retentionDecision`. The app writes a time on each record, but a browser writes the usage times from its own
 * clock, so Firestore's own time of the document has to be past the limit too. Both, or it stays. A record whose stored
 * time is missing, is not a timestamp or lies in the future is never deleted, only counted (`withoutTime`).
 *
 * Kill switch: nothing is deleted unless `platformConfig/app.expiredRecordDeletionEnabled` is exactly true (written by
 * the platform owner). Missing, false or unreadable: a dry run that only logs the counts. The log holds counts and
 * collection names, never an id, an email address or an IP address (`adminJobs` ids are user ids).
 *
 * At most `MAX_PER_COLLECTION` documents of each collection are read in one run; the next day carries on. A second run
 * finds nothing left to do. Every query by age is an equality or a range on one field of one collection, which the
 * automatic single-field indexes answer; `memberDetails` is the one collection group, read in the order of its paths
 * without a filter, and only a document at exactly the path above is looked at. No entry in firestore.indexes.json.
 *
 * Dependencies are injected so the plan is tested without Firestore; expiredRecords.emulator.test.js runs the real queries.
 */

const EXPIRED_RECORDS_SWITCH_FIELD = 'expiredRecordDeletionEnabled'
/** Promised in the Privacy Policy ("Product usage events and sessions are kept for 13 months"). */
const USAGE_RETENTION_MONTHS = 13
/** Owner decision 26 Dec: "keep the record of a deleted account for 12 months". */
const ACCOUNT_DELETION_RECORD_MONTHS = 12

const PAGE_SIZE = 200
const MAX_PER_COLLECTION = 5000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * `match`: only documents with this exact value are asked for (null = found by `timeField`).
 * `serverTime`: Firestore's own time that has to be past the limit too. `updateTime` where the record goes on being
 * written by the thing it describes (a session, a deletion); `createTime` where a later write is about something else
 * (a deleted account's events are unlinked from the person).
 * `fields` + `accepts`: a last check on the document itself. No other field is read, so no email address or IP address.
 */
const EXPIRED_RECORD_TARGETS = Object.freeze([
  Object.freeze({
    collection: 'productEvents',
    months: USAGE_RETENTION_MONTHS,
    match: null,
    timeField: 'createdAt',
    serverTime: 'createTime',
    fields: [],
    accepts: () => true,
  }),
  Object.freeze({
    collection: 'productSessions',
    months: USAGE_RETENTION_MONTHS,
    match: null,
    timeField: 'lastActivityAt',
    serverTime: 'updateTime',
    fields: [],
    accepts: () => true,
  }),
  Object.freeze({
    collection: 'adminJobs',
    months: ACCOUNT_DELETION_RECORD_MONTHS,
    match: Object.freeze({ field: 'type', value: 'accountDelete' }),
    timeField: 'completedAt',
    serverTime: 'updateTime',
    fields: ['type', 'status'],
    accepts: (row) => row.type === 'accountDelete' && row.status === 'completed',
  }),
  Object.freeze({
    collection: 'adminAuditLog',
    months: ACCOUNT_DELETION_RECORD_MONTHS,
    match: Object.freeze({ field: 'action', value: 'accountDelete' }),
    timeField: 'at',
    serverTime: 'createTime',
    fields: ['action', 'actorUid', 'targetUserId', 'requestId', 'phase'],
    // Only the row of a person who deleted their own account. The platform owner's rows carry a requestId and a phase.
    accepts: (row) =>
      row.action === 'accountDelete' &&
      typeof row.actorUid === 'string' &&
      row.actorUid !== '' &&
      row.actorUid === row.targetUserId &&
      row.requestId === undefined &&
      row.phase === undefined,
  }),
])

/** Not by age: see the top of this file. */
const MEMBER_DETAILS = Object.freeze({ collection: 'memberDetails', path: /^organizations\/[^/]+\/memberDetails\/[^/]+$/ })

/**
 * The same time of day `months` calendar months earlier (UTC). A day that month does not have becomes its last day.
 * NaN for anything but a whole number of months from 1 up, and nothing is older than NaN: a lost period deletes nothing.
 */
function calendarMonthsBefore(nowMs, months) {
  if (!Number.isFinite(nowMs) || !Number.isInteger(months) || months < 1) return NaN
  const now = new Date(nowMs)
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 0)).getUTCDate()
  const out = new Date(nowMs)
  out.setUTCDate(1)
  out.setUTCMonth(now.getUTCMonth() - months)
  out.setUTCDate(Math.min(now.getUTCDate(), lastDay))
  return out.getTime()
}

/** Epoch ms of a Firestore Timestamp; null for anything else (a text, a number, a map, nothing). */
function timestampMs(value) {
  if (!value || typeof value.toMillis !== 'function') return null
  const ms = value.toMillis()
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null
}

/**
 * The one place an age is worked out. `due` only when the stored time and Firestore's own time are both older than
 * `months` calendar months; `withoutTime` when either cannot be read or the stored time is over a day in the future.
 */
function retentionDecision({ storedAt, serverAt, months, nowMs }) {
  const stored = timestampMs(storedAt)
  const server = timestampMs(serverAt)
  if (stored == null || server == null || stored > nowMs + DAY_MS) return 'withoutTime'
  return Math.max(stored, server) < calendarMonthsBefore(nowMs, months) ? 'due' : 'keep'
}

/** An error for the log without its message: a Firestore message can name the document, so a user id. */
function errorCode(error) {
  return error && error.code != null ? String(error.code) : 'unknown'
}

/**
 * @param {object} deps
 * @param {object} deps.store
 *   deletionEnabled() → boolean                                     (platformConfig/app.expiredRecordDeletionEnabled)
 *   page(target, { cutoffMs, after, limit }) → [{ data, storedAt, serverAt, ... }]   (the next documents after `after`)
 *   countWithoutTime(target, nowMs) → number                        (targets found by their time only)
 *   memberDetailsPage({ after, limit }) → [{ path, uid, ... }]      (every company's `memberDetails`, in the order of the paths)
 *   peopleExist([uid]) → Map uid → boolean                          (whether `users/{uid}` is there; throws when it could not be read)
 *   deleteUnchanged(rows)                                           (refused when a row changed since it was read)
 * @param {number} [deps.now]
 * @param {{ info: Function, warn: Function, error: Function }} [deps.logger]
 */
async function deleteExpiredRecords(deps) {
  const nowMs = typeof deps.now === 'number' ? deps.now : Date.now()
  const log = deps.logger || { info() {}, warn() {}, error() {} }
  let enabled = false
  try {
    enabled = (await deps.store.deletionEnabled()) === true
  } catch (error) {
    log.warn('expired records switch unreadable; dry run', { code: errorCode(error) })
  }
  const collections = {}
  for (const target of EXPIRED_RECORD_TARGETS) {
    const counts = { read: 0, due: 0, deleted: 0, keptNewer: 0, leftOut: 0, withoutTime: 0, limitReached: false, failed: false }
    collections[target.collection] = counts
    try {
      await cleanCollection(target, counts, { store: deps.store, nowMs, enabled })
      // Found by time (`match` null): the oldest go first and tomorrow carries on. Found by value: every run begins at the
      // same document, so what lies after the limit is only reached once enough before it is old enough to go.
      if (counts.limitReached) {
        log.warn('expired records: more documents than one run reads', { collection: target.collection, limit: MAX_PER_COLLECTION, carriesOnTomorrow: !target.match })
      }
    } catch (error) {
      // One collection that fails does not stop the others; tomorrow's run tries it again.
      counts.failed = true
      log.error('expired records: a collection could not be finished', { collection: target.collection, code: errorCode(error) })
    }
  }
  const details = { read: 0, due: 0, deleted: 0, kept: 0, leftOut: 0, limitReached: false, failed: false }
  collections[MEMBER_DETAILS.collection] = details
  try {
    await cleanMemberDetails(details, { store: deps.store, enabled })
    if (details.limitReached) {
      log.warn('expired records: more documents than one run reads', { collection: MEMBER_DETAILS.collection, limit: MAX_PER_COLLECTION, carriesOnTomorrow: false })
    }
  } catch (error) {
    details.failed = true
    log.error('expired records: a collection could not be finished', { collection: MEMBER_DETAILS.collection, code: errorCode(error) })
  }
  log.info(enabled ? 'expired records deleted' : 'expired records (dry run, switch off): would delete', { dryRun: !enabled, collections })
  return { dryRun: !enabled, collections }
}

async function cleanCollection(target, counts, { store, nowMs, enabled }) {
  const cutoffMs = calendarMonthsBefore(nowMs, target.months)
  if (!Number.isFinite(cutoffMs)) throw new Error('no retention period')
  let after = null
  while (counts.read < MAX_PER_COLLECTION) {
    const limit = Math.min(PAGE_SIZE, MAX_PER_COLLECTION - counts.read)
    const rows = await store.page(target, { cutoffMs, after, limit })
    counts.read += rows.length
    const due = []
    for (const row of rows) {
      if (!target.accepts(row.data)) {
        counts.leftOut += 1
        continue
      }
      const decision = retentionDecision({ storedAt: row.storedAt, serverAt: row.serverAt, months: target.months, nowMs })
      if (decision === 'due') due.push(row)
      else if (decision === 'keep') counts.keptNewer += 1
      else counts.withoutTime += 1
    }
    counts.due += due.length
    if (enabled && due.length > 0) {
      await store.deleteUnchanged(due)
      counts.deleted += due.length
    }
    if (rows.length < limit) break
    after = rows[rows.length - 1]
    if (counts.read >= MAX_PER_COLLECTION) counts.limitReached = true
  }
  // A query by time never returns a document without one, so those are counted apart.
  if (!target.match) counts.withoutTime += await store.countWithoutTime(target, nowMs)
}

/** `answers`: Map uid → whether `users/{uid}` is there. No answer is not "gone": it throws. */
function personIsGone(answers, uid) {
  const exists = answers.get(uid)
  if (typeof exists !== 'boolean') throw new Error('not every person was read')
  return !exists
}

async function cleanMemberDetails(counts, { store, enabled }) {
  let after = null
  while (counts.read < MAX_PER_COLLECTION) {
    const limit = Math.min(PAGE_SIZE, MAX_PER_COLLECTION - counts.read)
    const rows = await store.memberDetailsPage({ after, limit })
    counts.read += rows.length
    const ours = rows.filter((row) => MEMBER_DETAILS.path.test(row.path))
    counts.leftOut += rows.length - ours.length
    // The people after their records: somebody deleted in between is found tomorrow.
    const answers = ours.length > 0 ? await store.peopleExist([...new Set(ours.map((row) => row.uid))]) : new Map()
    const due = ours.filter((row) => personIsGone(answers, row.uid))
    counts.due += due.length
    counts.kept += ours.length - due.length
    if (enabled && due.length > 0) {
      await store.deleteUnchanged(due)
      counts.deleted += due.length
    }
    if (rows.length < limit) break
    after = rows[rows.length - 1]
    if (counts.read >= MAX_PER_COLLECTION) counts.limitReached = true
  }
}

/** The Firestore access for `deleteExpiredRecords`, from the admin SDK. */
function createAdminExpiredRecordsStore(db) {
  // Required here, not at the top: the unit tests load this file without the functions' node_modules.
  const { FieldPath, Timestamp } = require('firebase-admin/firestore')
  return {
    async deletionEnabled() {
      const snap = await db.doc('platformConfig/app').get()
      return snap.exists && snap.get(EXPIRED_RECORDS_SWITCH_FIELD) === true
    },
    async page(target, { cutoffMs, after, limit }) {
      const collection = db.collection(target.collection)
      let query = target.match
        ? collection.where(target.match.field, '==', target.match.value).orderBy(FieldPath.documentId())
        : collection.where(target.timeField, '<', Timestamp.fromMillis(cutoffMs)).orderBy(target.timeField)
      query = query.select(...new Set([target.timeField, ...target.fields]))
      if (after) query = query.startAfter(after.snapshot)
      const snap = await query.limit(limit).get()
      return snap.docs.map((row) => ({ snapshot: row, data: row.data(), storedAt: row.get(target.timeField), serverAt: row[target.serverTime] }))
    },
    async countWithoutTime(target, nowMs) {
      const collection = db.collection(target.collection)
      // A range on a timestamp matches timestamps only: what is left has no time, another type, or one in the future.
      const all = (await collection.count().get()).data().count
      const readable = await collection
        .where(target.timeField, '>=', new Timestamp(-62135596800, 0))
        .where(target.timeField, '<=', Timestamp.fromMillis(nowMs + DAY_MS))
        .count()
        .get()
      return Math.max(0, all - readable.data().count)
    },
    async memberDetailsPage({ after, limit }) {
      let query = db.collectionGroup(MEMBER_DETAILS.collection).orderBy(FieldPath.documentId()).select()
      if (after) query = query.startAfter(after.snapshot)
      const snap = await query.limit(limit).get()
      return snap.docs.map((row) => ({ snapshot: row, path: row.ref.path, uid: row.id }))
    },
    async peopleExist(uids) {
      // One field of each, so that no email address is read; `exists` is the document's own, also without that field.
      const snaps = await db.getAll(...uids.map((uid) => db.collection('users').doc(uid)), { fieldMask: ['organizationId'] })
      return new Map(snaps.map((snap) => [snap.id, snap.exists]))
    },
    async deleteUnchanged(rows) {
      const batch = db.batch()
      for (const { snapshot } of rows) batch.delete(snapshot.ref, { lastUpdateTime: snapshot.updateTime })
      await batch.commit()
    },
  }
}

module.exports = {
  ACCOUNT_DELETION_RECORD_MONTHS,
  EXPIRED_RECORDS_SWITCH_FIELD,
  EXPIRED_RECORD_TARGETS,
  MAX_PER_COLLECTION,
  MEMBER_DETAILS,
  PAGE_SIZE,
  USAGE_RETENTION_MONTHS,
  calendarMonthsBefore,
  createAdminExpiredRecordsStore,
  deleteExpiredRecords,
  retentionDecision,
}
