import assert from 'node:assert/strict'
import test from 'node:test'
import { siteAuditAuthoredJobIds, siteAuditListOrder, siteAuditListStats, siteAuditsVisibleToViewer, siteAuditTypeChip } from './siteAuditLists'

const day = (d: number) => Date.UTC(2026, 11, d)
const audits = [
  { type: 'General', authorName: 'Ann', dateMs: day(9), createdAtMs: day(1), items: [{ imageURL: 'a' }, { imageURL: null }] },
  { type: 'Snags', authorName: 'Ben', dateMs: day(2), createdAtMs: day(12), items: [{ imageURL: 'b' }] },
  { type: 'Pre-start check', authorName: 'Cy', dateMs: null, createdAtMs: null, items: null },
  { type: 'Handover', authorName: 'Di', dateMs: day(3), createdAtMs: day(3), items: [] },
]

test('site audit list stats: items, photos and both "last" audits', () => {
  const stats = siteAuditListStats(audits, { typeReading: 'stored' })
  assert.equal(stats.auditCount, 4)
  assert.equal(stats.itemCount, 3)
  assert.equal(stats.photoCount, 2)
  assert.deepEqual(stats.lastByDate, { authorName: 'Ann', dateMs: day(9), createdAtMs: day(1) })
  assert.deepEqual(stats.lastByCreated, { authorName: 'Ben', dateMs: day(2), createdAtMs: day(12) })
  assert.deepEqual(siteAuditListStats(null, { typeReading: 'stored' }).lastByDate, null)
})

test('an audit type that is not one of the four reads as each app reads it today', () => {
  assert.deepEqual(siteAuditListStats(audits, { typeReading: 'stored' }).chips.map((c) => c.count), [0, 1, 0, 1])
  assert.deepEqual(siteAuditListStats(audits, { typeReading: 'grouped' }).chips, [
    { type: 'Pre-Start', count: 1 },
    { type: 'General', count: 1 },
    { type: 'Variations', count: 0 },
    { type: 'Snags', count: 1 },
    { type: 'Other', count: 1 },
  ])
  assert.deepEqual(siteAuditListStats(audits, { typeReading: 'general' }).chips.map((c) => c.count), [0, 3, 0, 1])
  assert.equal(siteAuditTypeChip('Handover', 'stored'), null)
  assert.equal(siteAuditTypeChip(null, 'grouped'), 'Other')
})

test('an operative sees audits marked for operatives and their own under any id; everyone else sees all', () => {
  const rows = [
    { id: 'a', visibleToOperatives: true, createdByUserId: 'x' },
    { id: 'b', visibleToOperatives: false, createdByUserId: 'former' },
    { id: 'c', visibleToOperatives: false, createdByUserId: 'x' },
    { id: 'd', visibleToOperatives: false },
  ]
  const ids = (viewer: { operativeMode: boolean; viewerIds: string[] }) => siteAuditsVisibleToViewer(rows, viewer).map((r) => r.id)
  assert.deepEqual(ids({ operativeMode: true, viewerIds: ['me', ' former '] }), ['a', 'b'])
  assert.deepEqual(ids({ operativeMode: true, viewerIds: [] }), ['a'])
  assert.deepEqual(ids({ operativeMode: false, viewerIds: [] }), ['a', 'b', 'c', 'd'])
  assert.deepEqual(siteAuditAuthoredJobIds([{ projectId: 'J1', createdByUserId: 'former' }, { projectId: '', createdByUserId: 'former' }], ['former']), ['J1'])
})

test('a job\'s audits stand by the audit date, and on the same day the one made last first', () => {
  const at = (d: number, h = 0, m = 0) => Date.UTC(2026, 11, d, h, m)
  const rows = [
    { id: 'made last, for an old day', dateMs: at(1), createdAtMs: at(20) },
    { id: 'phone, midday', dateMs: at(10, 12), createdAtMs: at(10, 12) },
    { id: 'website, midnight, made later', dateMs: at(10), createdAtMs: at(11) },
    { id: 'no date', dateMs: null, createdAtMs: at(5) },
    { id: 'nothing at all' },
    { id: 'late in the evening', dateMs: at(9, 23, 30), createdAtMs: at(12) },
  ]
  const ids = (zone?: string) => siteAuditListOrder(rows, zone).map((row) => row.id)
  assert.deepEqual(ids('Europe/London'), [
    'website, midnight, made later', 'phone, midday', 'late in the evening', 'no date', 'made last, for an old day', 'nothing at all',
  ])
  // In Paris half past eleven in the evening is the next day already.
  assert.deepEqual(ids('Europe/Paris').slice(0, 3), ['late in the evening', 'website, midnight, made later', 'phone, midday'])
  // "Last submitted" stays the audit made last, wherever it stands.
  assert.equal(siteAuditListStats(rows, { typeReading: 'stored' }).lastByCreated?.createdAtMs, at(20))
  assert.deepEqual(siteAuditListOrder(null), [])
})

test('two audits made at the same moment stand the same way round on every app', () => {
  const row = (id: string) => ({ id, dateMs: day(9), createdAtMs: day(9) })
  const ids = (rows: { id: string }[]) => siteAuditListOrder(rows, 'Europe/London').map((audit) => audit.id)
  assert.deepEqual(ids([row('B2'), row('a1')]), ['a1', 'B2'])
  assert.deepEqual(ids([row('a1'), row('B2')]), ['a1', 'B2'])
})
