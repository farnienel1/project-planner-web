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

test('the page asks for `reads` before it says "off" or "none", and the switch waits for the tracker', () => {
  const source = readFileSync(new URL('../../components/variations/VariationTrackerScreen.tsx', import.meta.url), 'utf8')
  assert.match(source, /\{!tracker\?\.enabled && reads\.tracker === 'read' \? \(\s*<div className="vt-empty">/)
  assert.match(source, /visible\.length === 0 && reads\.rows !== 'failed' \? \(/)
  assert.match(source, /reads\.rows === 'loading' \? VARIATIONS_LOADING : 'No variations\.'/)
  assert.match(source, /checked=\{Boolean\(tracker\?\.enabled\)\}[^}]*disabled=\{busy \|\| reads\.tracker !== 'read'\}/)
  assert.match(source, /reads\.rows === 'failed' \? VARIATIONS_NOT_LOADED : null, reads\.tracker === 'failed' \? VARIATION_TRACKER_NOT_LOADED : null/)
})
