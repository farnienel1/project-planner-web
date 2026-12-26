/** P702: a change to a saved site audit, through web's own store on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { SiteAudit, User } from '../../types/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'
import { adoptCurrentOrganization, siteAuditListStats, type SiteAuditEdit } from '../canonical/index.ts'
import { siteAuditStatsRows } from '../siteAudit/siteAuditCreateDraft.ts'
import { siteAuditPhotoPath } from '../siteAudit/siteAuditOutbox.ts'
import { siteAuditEditPhotoRecord, siteAuditItemsNow, siteAuditItemsOpened, type SiteAuditEditPhoto } from '../siteAudit/siteAuditEditPhotos.ts'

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
/** The stored audit as the page has it. */
const mapped = () => {
  const items = (audit().items as Data[]).map((row) => ({ ...row, imageCapturedAt: (row.imageCapturedAt as FakeTimestamp).toDate(), createdAt: new Date('2026-12-21T09:00:00Z') }))
  return { ...audit(), items } as unknown as SiteAudit
}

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
  // The older audit stands under the newer one (`siteAuditListOrder`).
  assert.deepEqual(audits.map((row) => row.id), ['audit-2', 'audit-1'])
  assert.equal(audits[1].createdAt.toISOString(), '2025-03-03T00:00:00.000Z')
  assert.equal(siteAuditListStats(siteAuditStatsRows(audits), { typeReading: 'stored' }).lastByCreated?.authorName, 'Pat Roe')
})

test('P836: a photo added, one replaced and one taken off a saved audit; the rest stays as it is stored now', async () => {
  const stored = audit()
  const second = { id: 'i-2', title: 'Wet floor', location: '', comments: '', assignee: '', imageURL: 'https://f/two.jpg', imageCapturedAt: at('2026-12-21T08:56:00Z') }
  store.set(PATH, { ...stored, items: [...(stored.items as Data[]), second, { ...second, id: 'i-3', title: 'Bins', imageURL: 'https://f/three.jpg' }] })
  const saved = mapped()
  const form: SiteAuditEdit = { ...opened, items: saved.items.map(({ id, title }) => ({ id, title, location: '', comments: '', assignee: '', annotations: '' })) }
  const itemsOpened = siteAuditItemsOpened(saved, form)
  const pick = (itemId: string, place: number, imageURL?: string): SiteAuditEditPhoto => ({
    file: new File(['x'], 'new.jpg', { type: 'image/jpeg' }), previewUrl: '', takenAt: new Date('2026-12-26T10:00:00Z'), place,
    upload: { itemId, status: imageURL ? 'done' : 'pending', progress: 0, attempts: 0, imageURL },
  })
  const photos = { 'i-2': pick('i-2', 1, 'https://f/two-again.jpg'), 'i-4': pick('i-4', 2, 'https://f/four.jpg') }
  const next = { ...form, items: [...form.items.slice(0, 2), { id: 'i-4', title: 'New door', location: '', comments: '', assignee: '', annotations: '' }] }
  // A colleague writes on the first item while the form is open.
  store.set(PATH, { ...audit(), items: (audit().items as Data[]).map((row) => (row.id === 'i-1' ? { ...row, comments: 'Tightened' } : row)) })
  const itemsNow = siteAuditItemsNow(itemsOpened, next, photos)
  assert.deepEqual(await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened: form, next, user: manager, itemsOpened, itemsNow }), [])
  const items = (audit().items as Data[]).map((row) => [row.id, row.title, row.comments, row.imageURL, (row.imageCapturedAt as FakeTimestamp).toDate().toISOString()])
  assert.deepEqual(items, [
    ['i-1', 'Loose rail', 'Tightened', 'https://f/one.jpg', '2026-12-21T08:55:00.000Z'],
    ['i-2', 'Wet floor', '', 'https://f/two-again.jpg', '2026-12-26T10:00:00.000Z'],
    ['i-4', 'New door', '', 'https://f/four.jpg', '2026-12-26T10:00:00.000Z'],
  ])
  // Pressed again with nothing changed: nothing is written, the photos included.
  writes.length = 0
  await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened: form, next: form, user: manager, itemsOpened, itemsNow: siteAuditItemsNow(itemsOpened, form, {}) })
  assert.equal(writes.length, 0)
  // Every photo picked has a name of its own, a second one for the same item too, and keeps it on a retry.
  const path = (itemId: string, place: number) => {
    const record = siteAuditEditPhotoRecord({ organizationId: ORG, auditId: 'audit-1', userId: 'u-2', openedAtMs: 1_000, itemId, photo: pick(itemId, place) })
    return siteAuditPhotoPath(record, itemId)
  }
  assert.deepEqual([path('i-2', 0), path('i-4', 1), path('i-2', 2)], [1_000, 1_001, 1_002].map((ms) => `organizations/${ORG}/siteAudits/audit-1/images/u-2_${ms}.jpg`))
})

test('174: two people who each take off a different one of the last two photos: the second is told, and the photo stays', async () => {
  audit().items = [...(audit().items as Data[]), { id: 'i-2', title: 'Cable', imageURL: 'https://f/two.jpg', imageCapturedAt: at('2026-12-21T08:56:00Z') }]
  const second = { id: 'i-2', title: 'Cable', location: '', comments: '', assignee: '', annotations: '' }
  const form = { ...opened, items: [...opened.items, second] }
  const both = siteAuditItemsOpened(mapped(), form)
  const takeOff = (id: string) => useSiteAuditStore.getState().editAudit(ORG, 'audit-1', {
    opened: form, next: { ...form, items: form.items.filter((item) => item.id !== id) }, user: manager, itemsOpened: both, itemsNow: both.filter((item) => item.id !== id),
  })
  await takeOff('i-1')
  const written = writes.length
  await assert.rejects(takeOff('i-2'), { message: 'Add at least one photo.' })
  assert.deepEqual([(audit().items as Data[]).map((row) => row.id), writes.length], [['i-2'], written])
})

test('the company switched while an audit is still being saved: it is saved, and stays out of the other company\'s list', async () => {
  const input = {
    id: 'audit-2', projectId: 'job-1', projectJobNumber: 'J-1', projectName: 'Block A', type: 'Safety Audit', authorName: 'Sam Lee',
    date: new Date('2026-12-21T00:00:00Z'), createdByUserId: 'u-1', visibleToOperatives: true, items: [],
  }
  const listed = () => useSiteAuditStore.getState().audits.map((row) => row.id)
  try {
    adoptCurrentOrganization('org-2', 'u-1')
    await useSiteAuditStore.getState().saveAudit(ORG, input)
    await useSiteAuditStore.getState().editAudit(ORG, 'audit-1', { opened, next: { ...opened, customTitle: 'South stairs' }, user: manager })
    assert.deepEqual([listed(), store.has(`organizations/${ORG}/siteAudits/audit-2`), audit().customTitle], [[], true, 'South stairs'])
    // Its own company open: listed at once, as before.
    adoptCurrentOrganization(ORG, 'u-1')
    await useSiteAuditStore.getState().saveAudit(ORG, input)
    assert.deepEqual(listed(), ['audit-2'])
  } finally {
    adoptCurrentOrganization('')
  }
})

test('a job\'s audits stand by the audit date: one saved now for an earlier day goes to its own place, and moves when its date is changed', async () => {
  const input = {
    projectId: 'job-1', projectJobNumber: 'J-1', projectName: 'Block A', type: 'Safety Audit', authorName: 'Sam Lee',
    createdByUserId: 'u-1', visibleToOperatives: true, items: [],
  }
  const { saveAudit, editAudit } = useSiteAuditStore.getState()
  const listed = () => useSiteAuditStore.getState().audits.map((row) => row.id)
  try {
    adoptCurrentOrganization(ORG, 'u-1')
    await saveAudit(ORG, { ...input, id: 'today', date: new Date('2026-12-26T00:00:00Z') })
    await saveAudit(ORG, { ...input, id: 'back-dated', date: new Date('2026-12-01T00:00:00Z') })
    // Saved on the phone at midday, made before the website's one of the same day.
    useSiteAuditStore.setState({ audits: [...useSiteAuditStore.getState().audits, { ...mapped(), id: 'phone', date: new Date('2026-12-26T12:00:00Z'), createdAt: new Date('2026-12-26T00:00:01Z') }] })
    await saveAudit(ORG, { ...input, id: 'audit-1', date: new Date('2026-12-21T00:00:00Z') })
    assert.deepEqual(listed(), ['today', 'phone', 'audit-1', 'back-dated'])
    assert.equal(siteAuditListStats(siteAuditStatsRows(useSiteAuditStore.getState().audits), { typeReading: 'stored' }).auditCount, 4)
    await editAudit(ORG, 'audit-1', { opened, next: { ...opened, dateKey: '2026-11-30' }, user: manager })
    assert.deepEqual(listed(), ['today', 'phone', 'back-dated', 'audit-1'])
  } finally {
    adoptCurrentOrganization('')
  }
})
