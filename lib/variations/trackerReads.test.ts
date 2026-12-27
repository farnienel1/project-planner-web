/** The VO tracker says "off" and "none" only once the settings and the variations were read, and says a read that failed. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'
import type { TrackerReads } from './trackerReads.ts'

const { TRACKER_READS_START, watchVariationTracker } = loadWithFakeFirestore<typeof import('./trackerReads.ts')>('../variations/trackerReads.ts')

const list = (docs: unknown[] = [], fromCache = false) => ({ docs, docChanges: () => docs, metadata: { fromCache, hasPendingWrites: false } })
const document = (data?: Record<string, unknown>) => ({ exists: () => data !== undefined, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } })

function open(job: string) {
  resetFirestore()
  const seen = { reads: TRACKER_READS_START as TrackerReads, enabled: null as boolean | null }
  const stop = watchVariationTracker({
    organizationId: 'org',
    parentId: job,
    onRows: () => undefined,
    onTracker: (tracker) => (seen.enabled = tracker.enabled),
    onReads: (change) => (seen.reads = { ...seen.reads, ...change }),
  })
  const [variations, log, copies, tracker] = listening
  assert.deepEqual([variations.path, log.path, copies.path, tracker.path], ['organizations/org/variations', `organizations/org/settings/variations_${job}`, 'organizations/org/settings', `organizations/org/variationTrackers/${job}`])
  return { seen, stop, variations, log, copies, tracker }
}

test('none is only said once every place a variation can be kept has answered', () => {
  const { seen, stop, variations, log, copies, tracker } = open('job-1')
  assert.deepEqual(seen.reads, { rows: 'loading', tracker: 'loading' })
  variations.next(list([], true))
  variations.next(list())
  log.next(document())
  assert.equal(seen.reads.rows, 'loading')
  copies.next(list())
  assert.deepEqual(seen.reads, { rows: 'read', tracker: 'loading' })
  tracker.next(document({ enabled: true }))
  assert.deepEqual([seen.reads.tracker, seen.enabled], ['read', true])
  stop()
  assert.ok(listening.every((row) => row.stopped))
})

test('a read that failed is said, and stays said when the other places answer after it', () => {
  const { seen, variations, log, copies, tracker } = open('job-2')
  const refused = Object.assign(new Error('no'), { code: 'permission-denied' })
  log.error!(refused)
  tracker.error!(refused)
  assert.deepEqual(seen.reads, { rows: 'failed', tracker: 'failed' })
  variations.next(list())
  copies.next(list())
  assert.deepEqual([seen.reads.rows, seen.enabled], ['failed', null])
})

test('the variations or their copies did not load: said, never taken for none; refused by the rules, the log of the job decides', () => {
  const refused = Object.assign(new Error('no'), { code: 'permission-denied' })
  for (const failing of ['variations', 'copies'] as const) {
    const job = open(`job-3-${failing}`)
    job.log.next(document())
    job[failing].error!(new Error('internal'))
    assert.equal(job.seen.reads.rows, 'failed', failing)
    job[failing === 'copies' ? 'variations' : 'copies'].next(list())
    assert.equal(job.seen.reads.rows, 'failed', failing)
  }
  const { seen, variations, log, copies } = open('job-4')
  variations.error!(refused)
  copies.error!(refused)
  assert.equal(seen.reads.rows, 'loading')
  log.next(document())
  assert.equal(seen.reads.rows, 'read')
})

test('no figure before the variations were read, on the tracker and on the Variations page of the job', () => {
  const tracker = readFileSync(new URL('../../components/variations/VariationTrackerScreen.tsx', import.meta.url), 'utf8')
  assert.match(tracker, /const rowsRead = reads\.rows === 'read'/)
  assert.equal(tracker.match(/<div className="vt-stat"><b>\{rowsRead \? [^\n]+ : '—'\}<\/b>/g)?.length, 3)
  const page = readFileSync(new URL('../../components/variations/VariationsWorkspace.tsx', import.meta.url), 'utf8')
  assert.match(page, /const rowsRead = !loading && !failed/)
  assert.equal(page.match(/\{rowsRead \? (?:counts\[status\]|counts\[item\.id\]|hoursText\(totals\.labourHours\)|money\(totals\.costTotal\)) : '—'\}/g)?.length, 4)
  assert.match(page, /\{rowsRead && visible\.length === 0 \? \(/, 'and no "No variations yet" either')
})

test('the page asks for `reads` before it says "off" or "none", and the switch waits for the tracker', () => {
  const source = readFileSync(new URL('../../components/variations/VariationTrackerScreen.tsx', import.meta.url), 'utf8')
  assert.match(source, /\{!tracker\?\.enabled && reads\.tracker === 'read' \? \(\s*<div className="vt-empty">/)
  assert.match(source, /visible\.length === 0 && reads\.rows !== 'failed' \? \(/)
  assert.match(source, /reads\.rows === 'loading' \? VARIATIONS_LOADING : 'No variations\.'/)
  assert.match(source, /checked=\{Boolean\(tracker\?\.enabled\)\}[^}]*disabled=\{busy \|\| reads\.tracker !== 'read'\}/)
  assert.match(source, /reads\.rows === 'failed' \? VARIATIONS_NOT_LOADED : null, reads\.tracker === 'failed' \? VARIATION_TRACKER_NOT_LOADED : null/)
})
