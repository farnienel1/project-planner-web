'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  EXPIRED_RECORD_TARGETS,
  MAX_PER_COLLECTION,
  MEMBER_DETAILS,
  PAGE_SIZE,
  calendarMonthsBefore,
  deleteExpiredRecords,
  retentionDecision,
} = require('./expiredRecords')

const NOW = Date.parse('2027-12-26T04:11:00Z')
const at = (iso) => ({ toMillis: () => Date.parse(iso) })
const iso = (ms) => new Date(ms).toISOString()

/** Documents by collection: `{ id, data, created, updated }`. `page` follows the same two orders as the real store. */
function fakeStore(seed, options = {}) {
  const docs = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]))
  const calls = { deletes: 0, collections: new Set() }
  const people = new Set(options.people || [])
  const store = {
    deletionEnabled: async () => options.enabled,
    async page(target, { cutoffMs, after, limit }) {
      calls.collections.add(target.collection)
      if (options.failOn === target.collection) throw Object.assign(new Error(`permission denied on ${target.collection}/secret-id`), { code: 7 })
      const stored = (row) => (row.data[target.timeField] && row.data[target.timeField].toMillis ? row.data[target.timeField].toMillis() : null)
      const rows = (docs[target.collection] || [])
        .filter((row) => (target.match ? row.data[target.match.field] === target.match.value : stored(row) != null && stored(row) < cutoffMs))
        .sort((a, b) => (target.match ? 0 : stored(a) - stored(b)) || (a.id < b.id ? -1 : 1))
      const from = after ? rows.findIndex((row) => (target.match ? row.id > after.id : stored(row) > after.ms || (stored(row) === after.ms && row.id > after.id))) : 0
      return (from < 0 ? [] : rows.slice(from, from + limit)).map((row) => ({
        id: row.id,
        ms: stored(row),
        collection: target.collection,
        data: row.data,
        storedAt: row.data[target.timeField],
        serverAt: target.serverTime === 'createTime' ? row.created : row.updated,
      }))
    },
    async countWithoutTime(target, nowMs) {
      return (docs[target.collection] || []).filter((row) => {
        const value = row.data[target.timeField]
        return !value || !value.toMillis || value.toMillis() > nowMs + 86400000
      }).length
    },
    async memberDetailsPage({ after, limit }) {
      calls.collections.add('memberDetails')
      const rows = [...(docs.memberDetails || [])].sort((a, b) => (a.id < b.id ? -1 : 1)).filter((row) => !after || row.id > after.id)
      return rows.slice(0, limit).map((row) => ({ id: row.id, path: row.id, uid: row.id.split('/').pop(), collection: 'memberDetails' }))
    },
    peopleExist: async (uids) => new Map(uids.map((uid) => [uid, people.has(uid)])),
    async deleteUnchanged(rows) {
      calls.deletes += 1
      for (const row of rows) docs[row.collection] = docs[row.collection].filter((doc) => doc.id !== row.id)
    },
  }
  return { store, docs, calls }
}

const record = (id, data, when, updated = when) => ({ id, data, created: at(when), updated: at(updated) })
const OLD = '2026-11-01T10:00:00Z' // 13 months and 25 days before NOW
const RECENT = '2026-12-01T10:00:00Z' // 12 months and 25 days before NOW

function seed() {
  return {
    productEvents: [
      record('e-old', { createdAt: at(OLD) }, OLD),
      record('e-recent', { createdAt: at(RECENT) }, RECENT),
      record('e-wrong-clock', { createdAt: at('2020-01-01T00:00:00Z') }, RECENT),
      record('e-no-time', {}, OLD),
      record('e-text-time', { createdAt: '2020-01-01T00:00:00Z' }, OLD),
      record('e-future', { createdAt: at('2099-01-01T00:00:00Z') }, OLD),
    ],
    productSessions: [
      record('s-old', { lastActivityAt: at(OLD) }, OLD),
      record('s-long', { lastActivityAt: at(OLD) }, OLD, RECENT),
    ],
    adminJobs: [
      record('done-old', { type: 'accountDelete', status: 'completed', completedAt: at(RECENT) }, RECENT),
      record('done-new', { type: 'accountDelete', status: 'completed', completedAt: at('2027-06-01T00:00:00Z') }, '2027-06-01T00:00:00Z'),
      record('unfinished', { type: 'accountDelete', status: 'running' }, OLD),
      record('no-time', { type: 'accountDelete', status: 'completed' }, OLD),
      record('other-job', { type: 'somethingElse', status: 'completed', completedAt: at(OLD) }, OLD),
    ],
    adminAuditLog: [
      record('self-old', { action: 'accountDelete', actorUid: 'U1', targetUserId: 'U1', at: at(RECENT) }, RECENT),
      record('self-new', { action: 'accountDelete', actorUid: 'U2', targetUserId: 'U2', at: at('2027-06-01T00:00:00Z') }, '2027-06-01T00:00:00Z'),
      record('by-owner', { action: 'accountDelete', actorUid: 'OWNER', targetUserId: 'U3', at: at(OLD) }, OLD),
      record('with-request', { action: 'accountDelete', actorUid: 'U4', targetUserId: 'U4', requestId: 'r', phase: 'completed', at: at(OLD) }, OLD),
      record('owner-action', { action: 'ownerDeleteUnfinishedUser', actorUid: 'OWNER', targetUserId: 'U5', requestId: 'r', phase: 'completed', at: at(OLD) }, OLD),
    ],
  }
}

const ids = (docs) => Object.fromEntries(Object.entries(docs).map(([name, rows]) => [name, rows.map((row) => row.id).sort()]))

test('calendar months: the same time of day, and the last day when that month is shorter', () => {
  assert.equal(iso(calendarMonthsBefore(NOW, 13)), '2026-11-26T04:11:00.000Z')
  assert.equal(iso(calendarMonthsBefore(NOW, 12)), '2026-12-26T04:11:00.000Z')
  assert.equal(iso(calendarMonthsBefore(Date.parse('2027-03-31T12:00:00Z'), 13)), '2026-02-28T12:00:00.000Z')
  assert.equal(iso(calendarMonthsBefore(Date.parse('2029-03-31T12:00:00Z'), 13)), '2028-02-29T12:00:00.000Z')
  assert.equal(iso(calendarMonthsBefore(Date.parse('2028-02-29T00:00:00Z'), 12)), '2027-02-28T00:00:00.000Z')
  assert.equal(iso(calendarMonthsBefore(Date.parse('2027-01-31T00:00:00Z'), 13)), '2025-12-31T00:00:00.000Z')
})

test('the age: due only when both times are past the limit; a time that cannot be read is never due', () => {
  const decide = (storedAt, serverAt, months = 13) => retentionDecision({ storedAt, serverAt, months, nowMs: NOW })
  const edge = '2026-11-26T04:11:00Z'
  assert.equal(decide(at(OLD), at(OLD)), 'due')
  assert.equal(decide(at(edge), at(edge)), 'keep', 'exactly 13 months is not older than 13 months')
  assert.equal(decide(at('2026-11-26T04:10:59Z'), at('2026-11-26T04:10:59Z')), 'due')
  assert.equal(decide(at('1970-01-01T00:00:00Z'), at(RECENT)), 'keep', 'a device clock that was wrong')
  assert.equal(decide(at(RECENT), at(OLD)), 'keep')
  for (const bad of [undefined, null, '', '2020-01-01', 0, 1577836800000, {}, new Date(0), { seconds: 0 }, { toMillis: () => NaN }]) {
    assert.equal(decide(bad, at(OLD)), 'withoutTime', String(bad))
    assert.equal(decide(at(OLD), bad), 'withoutTime', String(bad))
  }
  assert.equal(decide(at('2099-01-01T00:00:00Z'), at(OLD)), 'withoutTime')
  for (const months of [null, 0, -1, 1.5, NaN, '13']) assert.equal(decide(at(OLD), at(OLD), months), 'keep', `period ${months} deletes nothing`)
})

test('the list is fixed: four collections of ours, none of a company', () => {
  assert.deepEqual(EXPIRED_RECORD_TARGETS.map((row) => [row.collection, row.months]), [
    ['productEvents', 13],
    ['productSessions', 13],
    ['adminJobs', 12],
    ['adminAuditLog', 12],
  ])
  assert.ok(Object.isFrozen(EXPIRED_RECORD_TARGETS) && EXPIRED_RECORD_TARGETS.every(Object.isFrozen))
  assert.ok(EXPIRED_RECORD_TARGETS.every((row) => !row.collection.includes('/')))
  for (const name of ['adminJobs', 'adminAuditLog']) assert.equal(EXPIRED_RECORD_TARGETS.find((row) => row.collection === name).match.value, 'accountDelete')
})

test('switch on: only what is past its limit goes; a second run the same day changes nothing', async () => {
  const world = fakeStore(seed(), { enabled: true })
  const first = await deleteExpiredRecords({ store: world.store, now: NOW })
  const left = {
    productEvents: ['e-future', 'e-no-time', 'e-recent', 'e-text-time', 'e-wrong-clock'],
    productSessions: ['s-long'],
    adminJobs: ['done-new', 'no-time', 'other-job', 'unfinished'],
    adminAuditLog: ['by-owner', 'owner-action', 'self-new', 'with-request'],
  }
  assert.deepEqual(ids(world.docs), left)
  assert.equal(first.dryRun, false)
  const none = { limitReached: false, failed: false }
  assert.deepEqual(first.collections, {
    productEvents: { read: 2, due: 1, deleted: 1, keptNewer: 1, leftOut: 0, withoutTime: 3, ...none },
    productSessions: { read: 2, due: 1, deleted: 1, keptNewer: 1, leftOut: 0, withoutTime: 0, ...none },
    adminJobs: { read: 4, due: 1, deleted: 1, keptNewer: 1, leftOut: 1, withoutTime: 1, ...none },
    adminAuditLog: { read: 4, due: 1, deleted: 1, keptNewer: 1, leftOut: 2, withoutTime: 0, ...none },
    memberDetails: { read: 0, due: 0, deleted: 0, kept: 0, leftOut: 0, ...none },
  })
  const second = await deleteExpiredRecords({ store: world.store, now: NOW })
  assert.deepEqual(ids(world.docs), left)
  assert.ok(Object.values(second.collections).every((row) => row.due === 0 && row.deleted === 0))
  assert.deepEqual([...world.calls.collections].sort(), ['adminAuditLog', 'adminJobs', 'memberDetails', 'productEvents', 'productSessions'])
})

test('switch off, missing, nearly true or unreadable: the same counts, nothing deleted', async () => {
  for (const enabled of [false, undefined, null, 'true', 1]) {
    const world = fakeStore(seed(), { enabled })
    const before = ids(world.docs)
    const report = await deleteExpiredRecords({ store: world.store, now: NOW })
    assert.equal(report.dryRun, true)
    assert.equal(report.collections.productEvents.due, 1)
    assert.ok(Object.values(report.collections).every((row) => row.deleted === 0))
    assert.deepEqual(ids(world.docs), before)
    assert.equal(world.calls.deletes, 0)
  }
  const world = fakeStore(seed(), { enabled: true })
  world.store.deletionEnabled = async () => { throw new Error('denied') }
  assert.equal((await deleteExpiredRecords({ store: world.store, now: NOW })).dryRun, true)
  assert.equal(world.calls.deletes, 0)
})

test('the run limit holds, the next run carries on, and the log says so', async () => {
  const rows = Array.from({ length: MAX_PER_COLLECTION + 30 }, (_, n) => record(`e${String(n).padStart(6, '0')}`, { createdAt: at(OLD) }, OLD))
  const world = fakeStore({ productEvents: rows }, { enabled: true })
  const warnings = []
  const logger = { info() {}, warn: (...args) => warnings.push(args), error() {} }
  const first = await deleteExpiredRecords({ store: world.store, now: NOW, logger })
  assert.deepEqual(warnings, [['expired records: more documents than one run reads', { collection: 'productEvents', limit: MAX_PER_COLLECTION, carriesOnTomorrow: true }]])
  assert.equal(first.collections.productEvents.deleted, MAX_PER_COLLECTION)
  assert.equal(first.collections.productEvents.limitReached, true)
  assert.equal(world.docs.productEvents.length, 30)
  assert.equal(world.calls.deletes, MAX_PER_COLLECTION / PAGE_SIZE)
  warnings.length = 0
  const second = await deleteExpiredRecords({ store: world.store, now: NOW, logger })
  assert.equal(second.collections.productEvents.deleted, 30)
  assert.equal(second.collections.productEvents.limitReached, false)
  assert.deepEqual(warnings, [])
})

test('records with a wrong clock at the front do not stop the older ones behind them', async () => {
  const wrong = Array.from({ length: PAGE_SIZE + 5 }, (_, n) => record(`a${String(n).padStart(4, '0')}`, { createdAt: at('2020-01-01T00:00:00Z') }, RECENT))
  const world = fakeStore({ productEvents: [...wrong, record('z-old', { createdAt: at(OLD) }, OLD)] }, { enabled: true })
  const report = await deleteExpiredRecords({ store: world.store, now: NOW })
  assert.equal(report.collections.productEvents.deleted, 1)
  assert.equal(world.docs.productEvents.length, PAGE_SIZE + 5)
})

test('one collection that fails does not stop the others, and the log holds no id', async () => {
  const world = fakeStore(seed(), { enabled: true, failOn: 'productEvents' })
  const lines = []
  const logger = { info: (...args) => lines.push(args), warn: (...args) => lines.push(args), error: (...args) => lines.push(args) }
  const report = await deleteExpiredRecords({ store: world.store, now: NOW, logger })
  assert.equal(report.collections.productEvents.failed, true)
  assert.equal(report.collections.adminJobs.deleted, 1)
  const written = JSON.stringify(lines)
  for (const id of ['secret-id', 'done-old', 'self-old', 'U1', 'e-old']) assert.ok(!written.includes(id), id)
  assert.ok(lines.some(([message, meta]) => /could not be finished/.test(message) && meta.code === '7'))
})

const details = (...paths) => paths.map((id) => ({ id, data: {} }))

test('what a company keeps of a person goes when that person is gone, in every company, and only then', async () => {
  const rows = details('organizations/A/memberDetails/GONE', 'organizations/A/memberDetails/HERE', 'organizations/B/memberDetails/GONE', 'organizations/B/memberDetails/HERE')
  // The same name anywhere else is not ours to judge.
  const other = details('memberDetails/GONE', 'organizations/A/teams/T/memberDetails/GONE', 'users/GONE/memberDetails/GONE')
  const world = fakeStore({ memberDetails: [...rows, ...other] }, { enabled: false, people: ['HERE'] })
  const all = ids(world.docs)
  const dry = await deleteExpiredRecords({ store: world.store, now: NOW })
  const counts = { read: 7, due: 2, deleted: 0, kept: 2, leftOut: 3, limitReached: false, failed: false }
  assert.deepEqual([dry.dryRun, dry.collections.memberDetails], [true, counts])
  assert.deepEqual([ids(world.docs), world.calls.deletes], [all, 0])
  world.store.deletionEnabled = async () => true
  assert.deepEqual((await deleteExpiredRecords({ store: world.store, now: NOW })).collections.memberDetails, { ...counts, deleted: 2 })
  assert.deepEqual(ids(world.docs).memberDetails, all.memberDetails.filter((path) => !/^organizations\/[AB]\/memberDetails\/GONE$/.test(path)))
  assert.equal((await deleteExpiredRecords({ store: world.store, now: NOW })).collections.memberDetails.due, 0)
  assert.ok(Object.isFrozen(MEMBER_DETAILS))
})

test('a person who could not be read is never "gone": a failed read, or an answer that leaves somebody out, deletes nothing', async () => {
  const seedOf = () => ({ ...seed(), memberDetails: details('organizations/A/memberDetails/GONE', 'organizations/A/memberDetails/HERE') })
  for (const peopleExist of [
    async () => { throw Object.assign(new Error('unavailable users/HERE'), { code: 14 }) },
    async () => new Map(),
    async () => new Map([['GONE', false]]),
    async () => new Map([['GONE', false], ['HERE', undefined]]),
  ]) {
    const world = fakeStore(seedOf(), { enabled: true, people: ['HERE'] })
    world.store.peopleExist = peopleExist
    const lines = []
    const report = await deleteExpiredRecords({ store: world.store, now: NOW, logger: { info() {}, warn() {}, error: (...args) => lines.push(args) } })
    assert.deepEqual([report.collections.memberDetails.failed, report.collections.memberDetails.deleted], [true, 0])
    assert.equal(world.docs.memberDetails.length, 2)
    assert.ok(!/HERE|GONE/.test(JSON.stringify(lines)), 'no account id in the log')
    // The other collections are done all the same.
    assert.equal(report.collections.adminAuditLog.deleted, 1)
  }
})

test('the member details keep to the limit of one run, and the log says that the rest was not reached', async () => {
  const world = fakeStore({ memberDetails: details(...Array.from({ length: MAX_PER_COLLECTION + 5 }, (_, n) => `organizations/A/memberDetails/u${String(n).padStart(6, '0')}`)) }, { enabled: true })
  const warnings = []
  const { memberDetails } = (await deleteExpiredRecords({ store: world.store, now: NOW, logger: { info() {}, warn: (...args) => warnings.push(args), error() {} } })).collections
  assert.deepEqual([memberDetails.deleted, memberDetails.limitReached, world.docs.memberDetails.length], [MAX_PER_COLLECTION, true, 5])
  assert.deepEqual(warnings, [['expired records: more documents than one run reads', { collection: 'memberDetails', limit: MAX_PER_COLLECTION, carriesOnTomorrow: false }]])
})
