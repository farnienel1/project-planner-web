/** P702: a change to a saved site audit, through web's own store on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'
import { siteAuditListStats, type SiteAuditEdit } from '../canonical/index.ts'
import { siteAuditStatsRows } from '../siteAudit/siteAuditCreateDraft.ts'

type Data = Record<string, unknown>
const { useSiteAuditStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')

const ORG = 'org-1'
const PATH = `organizations/${ORG}/siteAudits/audit-1`
const at = (iso: string) => FakeTimestamp.fromDate(new Date(iso))
const manager = { id: 'u-2', permissions: { manager: true } } as unknown as User
const author = { id: 'u-1', permissions: { operativeMode: true } } as unknown as User
const opened: SiteAuditEdit = {
  type: 'Safety Audit', customTitle: 'North stairs', dateKey: '2026-12-21', visibleToOperatives: false,
  items: [{ id: 'i-1', title: 'Loose rail', location: 'Level 1', comments: '', assignee: '', annotations: '' }],
}
const audit = () => store.get(PATH) as Data

beforeEach(() => {
  resetFirestore({
    [PATH]: {
      id: 'audit-1', organizationId: ORG, projectId: 'job-1', projectJobNumber: 'J-1', projectName: 'Block A', type: 'Safety Audit', customTitle: 'North stairs',
      authorName: 'Sam Lee', createdByUserId: 'u-1', date: at('2026-12-21T00:00:00Z'), createdAt: at('2026-12-21T09:00:00Z'), visibleToOperatives: false,
      items: [{ id: 'i-1', title: 'Loose rail', location: 'Level 1', comments: '', assignee: '', imageURL: 'https://f/one.jpg', imageCapturedAt: at('2026-12-21T08:55:00Z') }],
    },
  })
  signInAs('u-2')
  useSiteAuditStore.setState({ audits: [] })
})

test('P702: a change writes what was changed; the author, the photo and its time stay', async () => {
  const before = structuredClone(audit())
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', {
    opened, next: { ...opened, customTitle: 'South stairs', dateKey: '2026-12-22', items: [{ ...opened.items[0], comments: 'Tighten' }] }, user: manager,
  })
  const after = audit()
  assert.equal(after.customTitle, 'South stairs')
  assert.equal((after.date as FakeTimestamp).toDate().toISOString(), '2026-12-22T00:00:00.000Z')
  const [item] = after.items as Data[]
  assert.deepEqual([item.comments, item.imageURL, (item.imageCapturedAt as FakeTimestamp).toDate().toISOString()], ['Tighten', 'https://f/one.jpg', '2026-12-21T08:55:00.000Z'])
  for (const key of ['createdByUserId', 'authorName', 'projectId', 'type', 'visibleToOperatives']) assert.deepEqual(after[key], before[key], key)
  assert.equal((after.createdAt as FakeTimestamp).toDate().toISOString(), '2026-12-21T09:00:00.000Z')
})

test('P702: "Save changes" with nothing changed writes nothing', async () => {
  const before = JSON.stringify(audit())
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: structuredClone(opened), user: manager })
  // What the author may not choose is no change either.
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: { ...opened, visibleToOperatives: true }, user: author })
  assert.deepEqual([writes.length, JSON.stringify(audit())], [0, before])
})

test('P701, P702: the author keeps a hidden audit hidden; an audit that is gone is not made again', async () => {
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: { ...opened, type: 'Quality Audit', visibleToOperatives: true }, user: author })
  assert.deepEqual([audit().type, audit().visibleToOperatives], ['Quality Audit', false])
  store.delete(PATH)
  writes.length = 0
  await assert.rejects(useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: { ...opened, type: 'Safety Audit', customTitle: 'x' }, user: manager }))
  assert.equal(store.has(PATH), false)
})

test('103: an old audit stored without the moment it was made counts from its own date, so it is not the one "Last submitted"', async () => {
  const old: Data = { ...audit(), date: at('2025-03-03T00:00:00Z') }
  delete old.createdAt
  store.set(PATH, old)
  const newer = { id: 'audit-2', type: 'Safety Audit', authorName: 'Pat Roe', date: new Date('2026-12-20T00:00:00Z'), createdAt: new Date('2026-12-20T10:00:00Z'), items: [] }
  useSiteAuditStore.setState({ audits: [{ id: 'audit-1' }, newer] as never })
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: { ...opened, customTitle: 'South stairs' }, user: manager })
  const audits = useSiteAuditStore.getState().audits
  assert.equal(audits[0].createdAt.toISOString(), '2025-03-03T00:00:00.000Z')
  assert.equal(siteAuditListStats(siteAuditStatsRows(audits), { typeReading: 'stored' }).lastByCreated?.authorName, 'Pat Roe')
})
