import assert from 'node:assert/strict'
import test from 'node:test'
import { siteAuditPhotoAnswer } from '@/lib/canonical/siteAuditPhotos'
import { createPromiseCache, siteAuditPdfKey } from './siteAuditPdfCache'
import type { SiteAudit } from '@/types'

const at = new Date(Date.UTC(2026, 11, 7, 19, 30))
const audit = (comments = 'test') =>
  ({
    id: 'A1', projectId: 'P1', projectJobNumber: 'C1095', projectName: 'Union St', type: 'General', customTitle: '', authorName: 'F',
    date: at, createdAt: at, visibleToOperatives: false,
    items: [{ id: 'i1', title: 'Key Fob', location: '', assignee: '', comments, annotations: '', imageURL: 'https://x/1.jpg', imageCapturedAt: at, createdAt: at }],
  }) as unknown as SiteAudit

test('site audit PDF key: the same audit gives the same key; any edit, logo or name change gives a new one (owner 7 Dec)', () => {
  const ctx = { organizationName: 'Raccord MEP', logoUrl: 'https://x/logo.png', timeZone: 'Europe/London' }
  assert.equal(siteAuditPdfKey(audit(), ctx), siteAuditPdfKey(audit(), { ...ctx }))
  assert.notEqual(siteAuditPdfKey(audit('edited'), ctx), siteAuditPdfKey(audit(), ctx))
  assert.notEqual(siteAuditPdfKey(audit(), { ...ctx, logoUrl: 'https://x/new.png' }), siteAuditPdfKey(audit(), ctx))
  assert.notEqual(siteAuditPdfKey(audit(), { ...ctx, organizationName: 'Other' }), siteAuditPdfKey(audit(), ctx))
})

test('promise cache: two clicks share one PDF; a kept result is reused; a refused or failed one is made again', async () => {
  let made = 0
  const cache = createPromiseCache<{ grey: number }>({ max: 2, keep: (value) => value.grey === 0 })
  const make = (grey: number) => () => new Promise<{ grey: number }>((resolve) => setTimeout(() => resolve({ grey: (made++, grey) }), 5))
  const [a, b] = await Promise.all([cache.get('k', make(0)), cache.get('k', make(0))])
  assert.equal(made, 1)
  assert.equal(a, b)
  assert.equal(cache.peek('k'), a)
  await cache.get('k', make(0))
  assert.equal(made, 1)
  await cache.get('grey', make(2))
  await cache.get('grey', make(2))
  assert.equal(made, 3, 'a PDF with grey boxes is not kept')
  await assert.rejects(cache.get('bad', () => Promise.reject(new Error('offline'))))
  assert.equal((await cache.get('bad', make(0))).grey, 0, 'a failure is tried again')
  await cache.get('k2', make(0))
  await cache.get('k3', make(0))
  assert.equal(cache.peek('k'), undefined, 'only the last few are kept')
})

test('promise cache: a byte cap drops the oldest; clear() forgets kept and running results (sign-out, company switch)', async () => {
  const cache = createPromiseCache<{ size: number }>({ max: 10, weigh: (value) => value.size, maxWeight: 100 })
  await cache.get('a', async () => ({ size: 60 }))
  await cache.get('b', async () => ({ size: 60 }))
  assert.equal(cache.peek('a'), undefined, 'over 100 bytes: the oldest goes')
  assert.ok(cache.peek('b'))
  await cache.get('huge', async () => ({ size: 500 }))
  assert.equal(cache.peek('huge'), undefined, 'one result over the cap is not kept')
  let release: (value: { size: number }) => void = () => undefined
  const running = cache.get('late', () => new Promise((resolve) => (release = resolve)))
  cache.clear()
  release({ size: 1 })
  await running
  assert.equal(cache.peek('late'), undefined, 'a build that finishes after clear() is not kept')
  assert.equal(cache.peek('b'), undefined)
})

test('review of #527: only 400 / 404 / 410 / 413 are permanent; a 401 / 403 (App Check or token not ready) is tried again', () => {
  for (const status of [400, 404, 410, 413]) assert.equal(siteAuditPhotoAnswer({ status }), 'never', String(status))
  for (const status of [401, 403, 408, 429, 500, 502, 503, 504]) assert.equal(siteAuditPhotoAnswer({ status }), 'tryAgain', String(status))
})
