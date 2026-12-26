/** P701: "Visible to operatives" of an audit that is still uploading, through web's own sender on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'
import { dayKeyInZone } from '../orgTime/zoneTime.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import type { SiteAuditOutboxRecord } from './siteAuditOutbox.ts'

const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')
const { useSiteAuditStore } = loadWithFakeFirestore<typeof import('../stores/siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { sendSiteAudit } = loadWithFakeFirestore<typeof import('./siteAuditSender.ts')>('../siteAudit/siteAuditSender.ts')

const manager = { permissions: { manager: true } }
const operative = { permissions: { operativeMode: true } }
/** Sam has this company open, with what Sam may do there. */
const open = (organizationId: string, level: object, id = 'u-1') =>
  useAuthStore.setState({ user: { id, organizationId, ...level }, organization: { id: organizationId } } as never)
const PATH = 'organizations/org-a/siteAudits/audit-1'
const hidden = (id = 'audit-1'): SiteAuditOutboxRecord => ({
  id, kind: 'project', organizationId: 'org-a', userId: 'u-1', createdAtMs: 1, updatedAtMs: 1,
  project: { id: 'job-1', jobNumber: 'J-1', siteName: 'Block A' },
  meta: { type: 'Safety Audit', customTitle: '', date: '2026-12-21', authorName: 'Sam Lee', visibleToOperatives: false },
  items: [{
    id: 'i-1', title: 'Loose rail', location: '', comments: '', assignee: '', annotations: '', takenAtMs: 1, photo: new Blob(['x'], { type: 'image/jpeg' }), fileName: 'one.jpg',
    upload: { itemId: 'i-1', status: 'done', progress: 1, attempts: 1, imageURL: 'https://f/one.jpg', storagePath: 'one.jpg' },
  }],
})

beforeEach(() => {
  resetFirestore()
  signInAs('u-1')
})

test('a manager in company A opens company B, where they are an operative, while the photos upload: the audit stays hidden', async () => {
  open('org-a', manager)
  const sending = sendSiteAudit(hidden())
  open('org-b', operative)
  assert.equal((await sending).saved, true)
  assert.equal(store.get(PATH)?.visibleToOperatives, false)
})

test('an audit an older page kept as hidden for an operative is saved visible, with its company open', async () => {
  open('org-a', operative)
  assert.equal((await sendSiteAudit(hidden())).saved, true)
  assert.equal(store.get(PATH)?.visibleToOperatives, true)
})

test('what the server refuses waits under "Not sent" with an ordinary sentence, and goes through once the company is open again', async () => {
  open('org-b', operative)
  const { saveAudit } = useSiteAuditStore.getState()
  useSiteAuditStore.setState({ saveAudit: async () => Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })) })
  const first = await sendSiteAudit(hidden())
  assert.deepEqual([first.saved, first.error], [false, 'Photos uploaded, but the audit was not saved: Ask an admin to check your access. Retry to save it.'])
  useSiteAuditStore.setState({ saveAudit })
  open('org-a', operative)
  assert.equal((await sendSiteAudit(first.record)).saved, true)
  assert.equal(store.get(PATH)?.visibleToOperatives, true)
})

test('187: the day of an audit is that day in its own company, whichever company is open when it is saved', async () => {
  // Made in a New York company; London is open by the time the photos are up.
  setActiveOrganizationTimeZone('Europe/London')
  open('org-b', operative)
  const queued = hidden()
  assert.equal((await sendSiteAudit({ ...queued, meta: { ...queued.meta, timeZone: 'America/New_York' } })).saved, true)
  const saved = store.get(PATH)?.date as { toDate: () => Date }
  assert.deepEqual([saved.toDate().toISOString(), dayKeyInZone(saved.toDate(), 'America/New_York')], ['2026-12-21T05:00:00.000Z', '2026-12-21'])
})

test('an audit was made when it was submitted, however long its photos took', async () => {
  open('org-a', operative)
  const submitted = Date.parse('2026-12-21T16:05:00.000Z')
  assert.equal((await sendSiteAudit({ ...hidden(), createdAtMs: submitted })).saved, true)
  const saved = store.get(PATH)?.createdAt as { toDate: () => Date }
  assert.equal(saved.toDate().getTime(), submitted)
})
