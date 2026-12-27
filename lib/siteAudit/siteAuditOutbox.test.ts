import test from 'node:test'
import { plainErrorReason } from '@/lib/errors/plainError'
import assert from 'node:assert/strict'
import { classifyUploadError, runPhotoUploads, uploadSummary, type PhotoUpload } from './auditPhotoUploads'
import {
  indexedDbOutboxStore,
  memoryOutboxStore,
  outboxRecordsToPrune,
  resilientOutboxStore,
  sendSiteAuditOutbox,
  SITE_AUDIT_WRONG_PERSON_MESSAGE,
  siteAuditCheckRefused,
  siteAuditPhotoPath,
  uploadSiteAuditPhoto,
  type SiteAuditOutboxRecord,
  type SiteAuditOutboxStore,
} from './siteAuditOutbox'

const noSleep = async () => {}
const pending = (itemId: string): PhotoUpload => ({ itemId, status: 'pending', progress: 0, attempts: 0 })

function record(count: number, overrides: Partial<SiteAuditOutboxRecord> = {}): SiteAuditOutboxRecord {
  return {
    id: 'audit-1',
    kind: 'project',
    organizationId: 'org-a',
    userId: 'u1',
    createdAtMs: 1,
    updatedAtMs: 1,
    project: { id: 'p1', jobNumber: 'C646', siteName: 'Site' },
    meta: { type: 'General', customTitle: '', date: '2026-11-17', authorName: 'Test Admin', visibleToOperatives: true },
    items: Array.from({ length: count }, (_, index) => ({
      id: `i${index + 1}`,
      title: `Item ${index + 1}`,
      location: '',
      comments: 'x'.repeat(index === 0 ? 5000 : 10),
      assignee: '',
      annotations: '',
      takenAtMs: 1_700_000_000_000,
      photo: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }),
      fileName: `p${index + 1}.jpg`,
      upload: pending(`i${index + 1}`),
    })),
    ...overrides,
  }
}

test('classifyUploadError: refusals are final with the real reason; stalls and network errors retry', () => {
  assert.equal(classifyUploadError({ code: 'storage/unauthorized', message: 'x' }).final, true)
  assert.match(classifyUploadError({ code: 'storage/unauthorized' }).message, /refused/)
  assert.equal(classifyUploadError({ code: 'storage/unauthenticated' }).final, true)
  const refused = Object.assign(new Error('This type of file cannot be uploaded.'), { name: 'UploadRefusedError' })
  assert.deepEqual(classifyUploadError(refused), { final: true, message: 'This type of file cannot be uploaded.' })
  assert.equal(classifyUploadError(Object.assign(new Error('stopped'), { code: 'upload/stalled' })).final, false)
  assert.equal(classifyUploadError({ code: 'storage/retry-limit-exceeded' }).final, false)
})

test('a stalled photo is retried and succeeds; others are not held up', async () => {
  const calls: Record<string, number> = {}
  const result = await runPhotoUploads({
    photos: ['a', 'b', 'c'].map(pending),
    sleep: noSleep,
    online: () => true,
    upload: async (id) => {
      calls[id] = (calls[id] ?? 0) + 1
      if (id === 'a' && calls[id] === 1) throw Object.assign(new Error('The photo upload stopped'), { code: 'upload/stalled' })
      return { imageURL: `https://x/${id}`, storagePath: `p/${id}` }
    },
  })
  assert.deepEqual(result.map((photo) => photo.status), ['done', 'done', 'done'])
  assert.equal(calls.a, 2)
  assert.equal(uploadSummary(result).label, 'All photos uploaded')
})

test('a refusal fails at once (no retries) and shows the real reason', async () => {
  let attempts = 0
  const result = await runPhotoUploads({
    photos: [pending('a')],
    sleep: noSleep,
    online: () => true,
    upload: async () => {
      attempts += 1
      throw Object.assign(new Error('User does not have permission'), { code: 'storage/unauthorized' })
    },
  })
  assert.equal(attempts, 1)
  assert.equal(result[0].status, 'failed')
  assert.equal(result[0].final, true)
  assert.match(result[0].error ?? '', /refused/)
  assert.equal(uploadSummary(result).label, '1 photo failed — Retry')
})

test('offline: photos fail at once with "No connection", never a long wait', async () => {
  let attempts = 0
  const result = await runPhotoUploads({
    photos: [pending('a'), pending('b')],
    sleep: noSleep,
    online: () => false,
    upload: async () => {
      attempts += 1
      return { imageURL: 'u', storagePath: 'p' }
    },
  })
  assert.equal(attempts, 0)
  assert.deepEqual(result.map((photo) => photo.status), ['failed', 'failed'])
  assert.match(result[0].error ?? '', /No connection/)
})

test('runs a few uploads at a time and handles 36 photos', async () => {
  let running = 0
  let peak = 0
  const result = await runPhotoUploads({
    photos: Array.from({ length: 36 }, (_, i) => pending(`i${i}`)),
    concurrency: 3,
    sleep: noSleep,
    online: () => true,
    upload: async (id) => {
      running += 1
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 1))
      running -= 1
      return { imageURL: `https://x/${id}`, storagePath: id }
    },
  })
  assert.equal(peak, 3)
  assert.equal(result.filter((photo) => photo.status === 'done').length, 36)
})

test('outbox: the audit is stored before any upload and kept when a photo fails; nothing is saved', async () => {
  const store = memoryOutboxStore()
  let storedBeforeUpload = false
  let saved = 0
  const result = await sendSiteAuditOutbox(record(3), {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async (_record, item) => {
      storedBeforeUpload ||= store.records.has('audit-1')
      if (item.id === 'i2') throw Object.assign(new Error('network'), { code: 'storage/retry-limit-exceeded' })
      return { imageURL: `https://x/${item.id}`, storagePath: `p/${item.id}` }
    },
    save: async () => {
      saved += 1
    },
  })
  assert.equal(storedBeforeUpload, true)
  assert.equal(saved, 0)
  assert.equal(result.saved, false)
  assert.match(result.error ?? '', /1 photo failed — Retry/)
  const kept = store.records.get('audit-1')
  assert.ok(kept, 'the audit is still listed after the failure')
  assert.deepEqual(kept!.items.map((item) => item.upload.status), ['done', 'failed', 'done'])
  assert.equal(kept!.items[0].comments.length, 5000, 'long detail text is kept')
})

test('outbox: Retry sends only the failed photo, then saves and removes the record', async () => {
  const store = memoryOutboxStore()
  const first = record(3)
  first.items[0].upload = { itemId: 'i1', status: 'done', progress: 1, attempts: 1, imageURL: 'https://x/i1', storagePath: 'p/i1' }
  first.items[2].upload = { itemId: 'i3', status: 'done', progress: 1, attempts: 1, imageURL: 'https://x/i3', storagePath: 'p/i3' }
  first.items[1].upload = { itemId: 'i2', status: 'failed', progress: 0, attempts: 3, error: 'network' }
  const sent: string[] = []
  let savedRecord: SiteAuditOutboxRecord | null = null
  const result = await sendSiteAuditOutbox(first, {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async (_record, item) => {
      sent.push(item.id)
      return { imageURL: `https://x/${item.id}`, storagePath: `p/${item.id}` }
    },
    save: async (rec) => {
      savedRecord = rec
    },
  })
  assert.deepEqual(sent, ['i2'])
  assert.equal(result.saved, true)
  assert.equal(store.records.has('audit-1'), false)
  assert.deepEqual(savedRecord!.items.map((item) => item.upload.imageURL), ['https://x/i1', 'https://x/i2', 'https://x/i3'])
})

test('outbox: a failed save keeps the record with every photo uploaded, so Retry only saves', async () => {
  const store = memoryOutboxStore()
  const result = await sendSiteAuditOutbox(record(2), {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async (_record, item) => ({ imageURL: `https://x/${item.id}`, storagePath: `p/${item.id}` }),
    save: async () => {
      throw new Error('Missing or insufficient permissions.')
    },
  })
  assert.equal(result.saved, false)
  assert.match(result.error ?? '', /not saved: The server refused it\. Retry to save it\./)
  assert.deepEqual(store.records.get('audit-1')!.items.map((item) => item.upload.status), ['done', 'done'])
})

test('outbox list is per organisation and user', async () => {
  const store = memoryOutboxStore()
  await store.put(record(1))
  await store.put(record(1, { id: 'audit-2', userId: 'u2' }))
  await store.put(record(1, { id: 'audit-3', organizationId: 'org-b' }))
  assert.deepEqual((await store.list('org-a', 'u1')).map((r) => r.id), ['audit-1'])
})


// Review of #389 ---------------------------------------------------------------------------------------------------

/** A fake IndexedDB whose transactions end with `ending` (complete, error or abort), to test the browser store. */
function fakeIndexedDb(ending: 'complete' | 'abort' | 'requestError') {
  const db = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction() {
      const transaction: Record<string, unknown> = { error: null }
      const request: Record<string, unknown> = { result: undefined, error: null }
      const store = { put: () => request, get: () => request, getAll: () => request, delete: () => request }
      transaction.objectStore = () => store
      setTimeout(() => {
        if (ending === 'complete') (transaction.oncomplete as () => void)?.()
        else if (ending === 'abort') {
          transaction.error = new DOMException('Quota exceeded', 'QuotaExceededError')
          ;(transaction.onabort as () => void)?.()
        } else {
          request.error = new Error('request failed')
          ;(request.onerror as () => void)?.()
        }
      }, 0)
      return transaction
    },
  }
  return {
    open() {
      const request: Record<string, unknown> = { result: db }
      setTimeout(() => (request.onsuccess as () => void)?.(), 0)
      return request
    },
  }
}

test('browser store: a quota-full abort or a failed request rejects (so the memory fallback takes over)', async () => {
  const original = (globalThis as { indexedDB?: unknown }).indexedDB
  try {
    for (const ending of ['abort', 'requestError'] as const) {
      ;(globalThis as { indexedDB?: unknown }).indexedDB = fakeIndexedDb(ending)
      await assert.rejects(indexedDbOutboxStore().put(record(1)), ending)
    }
    ;(globalThis as { indexedDB?: unknown }).indexedDB = fakeIndexedDb('complete')
    await indexedDbOutboxStore().put(record(1))
  } finally {
    ;(globalThis as { indexedDB?: unknown }).indexedDB = original
  }
})

function failingStore(): SiteAuditOutboxStore & { fail: boolean } {
  const inner = memoryOutboxStore()
  const wrap = <A extends unknown[], R>(run: (...args: A) => Promise<R>) => async (...args: A) => {
    if (state.fail) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    return run(...args)
  }
  const state = {
    fail: true,
    put: wrap(inner.put),
    get: wrap(inner.get),
    list: wrap(inner.list),
    listAll: wrap(inner.listAll),
    remove: wrap(inner.remove),
  }
  return state
}

test('fallback is per record: a refused write stays in this tab; removes reach both copies; later writes go back to the browser', async () => {
  const primary = failingStore()
  const memoryOnly = new Set<string>()
  const store = resilientOutboxStore(primary, memoryOutboxStore(), memoryOnly)
  await store.put(record(1, { id: 'a' }))
  assert.deepEqual([...memoryOnly], ['a'])
  assert.equal((await store.list('org-a', 'u1')).length, 1)
  primary.fail = false
  await store.put(record(1, { id: 'b' }))
  assert.deepEqual([...memoryOnly], ['a'])
  await store.put(record(1, { id: 'a', updatedAtMs: 5 }))
  assert.deepEqual([...memoryOnly], [])
  await store.remove('a')
  assert.equal(await store.get('a'), null, 'removed from both copies: never comes back')
  assert.deepEqual((await store.list('org-a', 'u1')).map((row) => row.id), ['b'])
})

test('a record whose audit is already saved is removed, never written again (no stale overwrite)', async () => {
  const store = memoryOutboxStore()
  let saves = 0
  const result = await sendSiteAuditOutbox(record(2), {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async () => ({ imageURL: 'u', storagePath: 'p' }),
    save: async () => {
      saves += 1
    },
    savedAlready: async () => true,
  })
  assert.equal(result.saved, true)
  assert.equal(saves, 0)
  assert.equal(store.records.size, 0)
})

test('§26: a personal audit whose "saved already?" check is refused (permission-denied) is saved anyway', async () => {
  // Owner report 7 Dec: the check before the save was refused ("Missing or insufficient permissions") and every
  // Retry failed. The save now goes ahead; it is the full document, so writing it again is harmless.
  const store = memoryOutboxStore()
  const saved: SiteAuditOutboxRecord[] = []
  const result = await sendSiteAuditOutbox(record(1, { kind: 'personal', project: undefined }), {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async () => ({ imageURL: 'u', storagePath: 'p' }),
    save: async (r) => {
      saved.push(r)
    },
    savedAlready: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })
    },
    signedInUserId: () => 'u1',
  })
  assert.equal(result.saved, true)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].createdAtMs, 1, 'the record keeps its own created time for the save')
  assert.equal(store.records.size, 0)
})

test('a personal audit whose check cannot reach the server is not saved: the record waits for Retry', async () => {
  for (const failure of [
    Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' }),
    Object.assign(new Error('Deadline exceeded.'), { code: 'deadline-exceeded' }),
    new Error('timeout'),
  ]) {
    const store = memoryOutboxStore()
    const result = await sendSiteAuditOutbox(record(1, { kind: 'personal', project: undefined }), {
      store,
      sleep: noSleep,
      online: () => true,
      uploadPhoto: async () => ({ imageURL: 'u', storagePath: 'p' }),
      save: async () => assert.fail(`must not save after "${failure.message}"`),
      savedAlready: async () => {
        throw failure
      },
      signedInUserId: () => 'u1',
    })
    assert.equal(result.saved, false, failure.message)
    assert.equal(store.records.size, 1)
    assert.equal(store.records.get('audit-1')?.items[0].upload.status, 'done', 'the uploaded photo is kept done for Retry')
    assert.equal(store.records.get('audit-1')?.lastError, `Photos uploaded, but the audit was not saved: ${plainErrorReason(failure)} Retry to save it.`)
  }
})

test('a project audit is never saved after a failed check, refused or not: a stored copy may have been edited since', async () => {
  for (const failure of [Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }), Object.assign(new Error('offline'), { code: 'unavailable' })]) {
    const store = memoryOutboxStore()
    const result = await sendSiteAuditOutbox(record(1), {
      store,
      sleep: noSleep,
      online: () => true,
      uploadPhoto: async () => ({ imageURL: 'u', storagePath: 'p' }),
      save: async () => assert.fail('a project audit must not be saved after a failed check'),
      savedAlready: async () => {
        throw failure
      },
      signedInUserId: () => 'u1',
    })
    assert.equal(result.saved, false, failure.message)
    assert.equal(store.records.size, 1)
  }
})

test('siteAuditCheckRefused: only a rules refusal counts', () => {
  assert.equal(siteAuditCheckRefused({ code: 'permission-denied' }), true)
  assert.equal(siteAuditCheckRefused({ code: 'firestore/permission-denied' }), true)
  for (const code of ['unavailable', 'deadline-exceeded', 'unauthenticated', undefined]) assert.equal(siteAuditCheckRefused({ code }), false)
  assert.equal(siteAuditCheckRefused(new Error('offline')), false)
  assert.equal(siteAuditCheckRefused(null), false)
})

test('a personal audit whose check is refused and whose save then fails (offline): the record waits for Retry, photos kept done', async () => {
  const store = memoryOutboxStore()
  const result = await sendSiteAuditOutbox(record(1, { kind: 'personal', project: undefined }), {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async () => ({ imageURL: 'u', storagePath: 'p' }),
    save: async () => {
      throw new Error('Failed to get document because the client is offline.')
    },
    savedAlready: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })
    },
  })
  assert.equal(result.saved, false)
  assert.equal(store.records.size, 1)
  assert.equal(store.records.get('audit-1')?.items[0].upload.status, 'done', 'the uploaded photo is kept done for Retry')
  assert.match(store.records.get('audit-1')?.lastError ?? '', /not saved: Check your connection and try again\. Retry to save it\./)
})

test('Retry by someone other than the maker: the friendly message, no check and no save', async () => {
  const store = memoryOutboxStore()
  const audit = record(1)
  audit.items[0].upload = { itemId: 'i1', status: 'done', progress: 1, attempts: 1, imageURL: 'u', storagePath: 'p' }
  const result = await sendSiteAuditOutbox(audit, {
    store,
    sleep: noSleep,
    online: () => true,
    uploadPhoto: async () => assert.fail('nothing to upload'),
    save: async () => assert.fail('must not save under someone else'),
    savedAlready: async (r) => {
      // The first, quiet check may run; the one before the save must not.
      assert.equal(r.id, 'audit-1')
      return false
    },
    signedInUserId: () => 'someone-else',
  })
  assert.equal(result.saved, false)
  assert.equal(
    store.records.get('audit-1')?.lastError,
    `Photos uploaded, but the audit was not saved. ${SITE_AUDIT_WRONG_PERSON_MESSAGE}`
  )
})

test('pruning: older than 30 days, and this person\'s records in companies they left (complete list only)', () => {
  const day = 24 * 60 * 60 * 1000
  const now = 100 * day
  const rows = [
    { id: 'old', organizationId: 'org-a', userId: 'u1', createdAtMs: now - 40 * day, updatedAtMs: now - 31 * day },
    { id: 'fresh', organizationId: 'org-a', userId: 'u1', createdAtMs: now - day, updatedAtMs: now - day },
    { id: 'left', organizationId: 'org-x', userId: 'u1', createdAtMs: now - day, updatedAtMs: now - day },
    { id: 'other-user', organizationId: 'org-x', userId: 'u2', createdAtMs: now - day, updatedAtMs: now - day },
  ]
  assert.deepEqual(outboxRecordsToPrune(rows, { nowMs: now }), ['old'])
  assert.deepEqual(outboxRecordsToPrune(rows, { nowMs: now, userId: 'u1', memberOrganizationIds: ['org-a'] }), ['old', 'left'])
})

test('after a stall the rest go one at a time', async () => {
  let stalledYet = false
  let late = 0
  let lateMost = 0
  const order: string[] = []
  await runPhotoUploads({
    photos: ['a', 'b', 'c', 'd', 'e', 'f'].map(pending),
    sleep: noSleep,
    online: () => true,
    upload: async (id, { attempt }) => {
      if (id === 'a' && attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, 2))
        stalledYet = true
        throw Object.assign(new Error('stopped'), { code: 'upload/stalled' })
      }
      const startedLate = stalledYet && ['d', 'e', 'f'].includes(id)
      if (startedLate) {
        late += 1
        lateMost = Math.max(lateMost, late)
      }
      order.push(id)
      await new Promise((resolve) => setTimeout(resolve, 10))
      if (startedLate) late -= 1
      return { imageURL: `https://x/${id}`, storagePath: id }
    },
  })
  assert.equal(order.length, 6)
  assert.equal(lateMost, 1, 'photos after the stall upload one at a time')
})

test('review of #389: three photos uploaded at once never share a name, and a retry keeps each name', async () => {
  const audit = record(3, { userId: 'UID1abc', createdAtMs: 1_763_400_000_000 })
  const paths: string[] = []
  // Every upload "starts" in the same millisecond: the names must still differ.
  const upload = async (path: string) => {
    paths.push(path)
    return { imageURL: `https://x/${path}`, storagePath: path }
  }
  const sent = await sendSiteAuditOutbox(audit, {
    store: memoryOutboxStore(),
    concurrency: 3,
    sleep: noSleep,
    online: () => true,
    now: () => 1_763_400_000_000,
    uploadPhoto: (rec, item, onProgress) => uploadSiteAuditPhoto(rec, item.id, onProgress, { upload, existingImageURL: async () => null }),
    save: async () => {},
  })
  assert.equal(sent.saved, true)
  assert.equal(new Set(paths).size, 3, 'three distinct objects')
  assert.deepEqual(
    paths.slice().sort(),
    [0, 1, 2].map((i) => `organizations/org-a/siteAudits/audit-1/images/UID1abc_${1_763_400_000_000 + i}.jpg`).sort()
  )
  // A retry of the same audit asks for the same names again (it replaces its own earlier upload).
  assert.equal(siteAuditPhotoPath(audit, 'i2'), paths.find((p) => p.endsWith('_1763400000001.jpg')))
  assert.equal(siteAuditPhotoPath(audit, 'i2'), siteAuditPhotoPath({ ...audit, updatedAtMs: 99 }, 'i2'))
  // Personal audits follow the same rule under their own folder.
  const personal = { ...audit, kind: 'personal' as const }
  assert.equal(siteAuditPhotoPath(personal, 'i1'), 'organizations/org-a/personalSiteAudits/UID1abc/audit-1/UID1abc_1763400000000.jpg')
  assert.equal(siteAuditPhotoPath(audit, 'missing'), null)
})

test('review of #389: a refused overwrite of a photo that is already there counts as uploaded', async () => {
  const audit = record(1, { userId: 'UID1abc', createdAtMs: 5 })
  const refused = Object.assign(new Error('refused'), { code: 'storage/unauthorized' })
  const done = await uploadSiteAuditPhoto(audit, 'i1', () => {}, {
    upload: async () => {
      throw refused
    },
    existingImageURL: async (path) => `https://cdn/${path}`,
  })
  assert.deepEqual(done, { imageURL: 'https://cdn/organizations/org-a/siteAudits/audit-1/images/UID1abc_5.jpg', storagePath: 'organizations/org-a/siteAudits/audit-1/images/UID1abc_5.jpg' })
  // Not there: still refused, with the real error.
  await assert.rejects(
    uploadSiteAuditPhoto(audit, 'i1', () => {}, { upload: async () => { throw refused }, existingImageURL: async () => null }),
    /refused/
  )
  // Any other failure is not looked up.
  let looked = false
  await assert.rejects(
    uploadSiteAuditPhoto(audit, 'i1', () => {}, {
      upload: async () => { throw Object.assign(new Error('net'), { code: 'storage/retry-limit-exceeded' }) },
      existingImageURL: async () => { looked = true; return 'x' },
    }),
    /net/
  )
  assert.equal(looked, false)
})

test('review of #389: an aborted send uploads nothing more and never saves', async () => {
  const controller = new AbortController()
  let saved = false
  const started: string[] = []
  const store = memoryOutboxStore()
  const result = await sendSiteAuditOutbox(record(3), {
    store,
    concurrency: 1,
    sleep: noSleep,
    online: () => true,
    signal: controller.signal,
    uploadPhoto: async (_rec, item) => {
      started.push(item.id)
      if (item.id === 'i1') {
        controller.abort()
        return { imageURL: 'u1', storagePath: 'p1' }
      }
      throw Object.assign(new Error('The upload was stopped.'), { code: 'upload/aborted' })
    },
    save: async () => {
      saved = true
    },
  })
  assert.equal(saved, false)
  assert.equal(result.saved, false)
  // The photo that finished keeps its path, so the sign-out removal can delete it.
  assert.equal(result.record.items[0].upload.storagePath, 'p1')
  assert.ok(started.length <= 3)
})
