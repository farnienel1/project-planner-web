import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LONDON_TIME_ZONE } from '../orgTime/zoneTime.ts'
import { worksCardDeadline, worksCardProgress } from '../canonical/worksCards.ts'
import { deriveWorkStatus } from './workStatus.ts'

// Rulebook 1.122.0: the days chip and the ring are `worksCardDeadline` / `worksCardProgress` (moved from
// `daysLeftCaption`, `timelineProgressPercent` and `lib/projects/programmeDates.ts`).
const job = (start: string, end: string, isLive = true) => ({ id: 'p', isLive, startDate: new Date(start), endDate: new Date(end) })

test('days left caption uses calendar days, not 24-hour periods', () => {
  const now = new Date('2026-09-22T15:49:00.000Z')
  const start = '2026-09-01T00:00:00.000Z'
  assert.equal(worksCardDeadline(job(start, '2026-09-24T00:00:00.000Z'), now, LONDON_TIME_ZONE).label, '2 days left')
  assert.equal(worksCardDeadline(job(start, now.toISOString()), now, LONDON_TIME_ZONE).label, 'Ends today')
  assert.equal(worksCardDeadline(job(start, '2026-09-23T00:00:00.000Z'), now, LONDON_TIME_ZONE).label, '1 day left')
})

test('programme percent tracks calendar span when the end date moves', () => {
  const now = new Date('2026-09-22T12:00:00.000Z')
  const start = '2026-09-01T00:00:00.000Z'
  const early = worksCardProgress(job(start, '2026-09-24T00:00:00.000Z'), now, LONDON_TIME_ZONE)
  const later = worksCardProgress(job(start, '2026-10-01T00:00:00.000Z'), now, LONDON_TIME_ZONE)
  assert.equal(early > later, true)
  assert.equal(worksCardProgress(job(start, '2026-09-24T00:00:00.000Z', false), now, LONDON_TIME_ZONE), 100)
})

test('live jobs stay active through the programme end calendar day', () => {
  const now = new Date('2026-09-24T15:00:00.000Z')
  const project = {
    isLive: true,
    startDate: new Date('2026-09-01T00:00:00.000Z'),
    endDate: new Date('2026-09-24T00:00:00.000Z'),
  }
  assert.equal(deriveWorkStatus(project, now, LONDON_TIME_ZONE), 'active')
  assert.equal(
    deriveWorkStatus(project, new Date('2026-09-25T08:00:00.000Z'), LONDON_TIME_ZONE),
    'completed'
  )
})
