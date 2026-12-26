/**
 * Rulebook 1.122.0 §21 (P19 Part A): the job list cards. Web's own outputs are locked in
 * `lib/projects/worksCardsWebLock.test.ts` (recorded before the move); these lock the plain-JSON shapes iOS passes.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { jobManagerDisplayName, jobTypeDisplay, jobTypeSwatch, worksCardDeadline, worksCardProgress, worksCards, worksListSearch } from './worksCards.ts'
import { worksCardContractCases } from './worksCards.samples.ts'
import { jobWorkStatus } from './worksLists.ts'

const LONDON = 'Europe/London'
const NOW = Date.parse('2026-12-08T10:00:00.000Z')

test('1.122.0: progress and days chip from day keys (parseJobDocument shape)', () => {
  const job = { id: 'j', isLive: true, startDayKey: '2026-12-01', endDayKey: '2026-12-11' }
  assert.equal(worksCardProgress(job, NOW, LONDON), 70)
  assert.deepEqual(worksCardDeadline(job, NOW, LONDON), { kind: 'remaining', days: 3, label: '3 days left', tone: 'soon' })
  assert.deepEqual(worksCardDeadline({ ...job, endDayKey: '2026-12-23' }, NOW, LONDON), { kind: 'remaining', days: 15, label: '15 days left', tone: 'ok' })
  assert.deepEqual(worksCardDeadline({ ...job, endDayKey: '2026-12-08' }, NOW, LONDON), { kind: 'remaining', days: 0, label: 'Ends today', tone: 'soon' })
})

test('1.122.0: past the end is Completed, never overdue; inactive is Inactive at 100%', () => {
  const past = { id: 'j', isLive: true, startDayKey: '2026-11-01', endDayKey: '2026-12-05' }
  assert.equal(worksCardProgress(past, NOW, LONDON), 100)
  assert.deepEqual(worksCardDeadline(past, NOW, LONDON), { kind: 'completed', days: 0, label: 'Completed', tone: 'done' })
  const closed = { ...past, endDayKey: '2026-12-20', isLive: false }
  assert.equal(worksCardProgress(closed, NOW, LONDON), 100)
  assert.deepEqual(worksCardDeadline(closed, NOW, LONDON), { kind: 'inactive', days: 0, label: 'Inactive', tone: 'done' })
  const backwards = { id: 'j', isLive: true, startDayKey: '2026-12-20', endDayKey: '2026-12-01' }
  assert.equal(worksCardProgress(backwards, NOW, LONDON), 0)
  assert.equal(worksCardDeadline(backwards, NOW, LONDON).label, 'Completed')
})

test('1.122.0: no dates stored: 0% and no chip', () => {
  const job = { id: 'j', isLive: true, startDayKey: null, endDayKey: null, startMs: null, endMs: null }
  assert.equal(worksCardProgress(job, NOW, LONDON), 0)
  assert.deepEqual(worksCardDeadline(job, NOW, LONDON), { kind: 'none', days: 0, label: '', tone: 'done' })
  assert.equal(worksCardProgress({ ...job, startDayKey: '2026-12-01' }, NOW, LONDON), 0)
  assert.equal(worksCardDeadline({ ...job, endDayKey: '2026-12-11' }, NOW, LONDON).label, '3 days left')
})

test('1.122.0: the organisation day, not the device or London', () => {
  const job = { id: 'j', isLive: true, startMs: Date.parse('2026-12-01T12:00:00.000Z'), endMs: Date.parse('2026-12-08T12:00:00.000Z') }
  const now = Date.parse('2026-12-08T03:00:00.000Z')
  assert.equal(worksCardProgress(job, now, LONDON), 100)
  assert.equal(worksCardDeadline(job, now, LONDON).label, 'Ends today')
  assert.equal(worksCardProgress(job, now, 'America/New_York'), 86)
  assert.equal(worksCardDeadline(job, now, 'America/New_York').label, '1 day left')
})

test("a job manager of this company whose own company is another one is named; everybody with one company reads as before", () => {
  const person = (id: string, organizationId: string, over = {}) => ({ id, firstName: id, surname: 'Lee', email: `${id}@x.test`, isActive: true, passwordSet: true, organizationId, permissions: { manager: true }, ...over })
  const managers = ['kim', 'eve'].map((id) => ({ id: `row-${id}`, firstName: id, lastName: 'Lee', email: `${id}@x.test`, isActive: true }))
  const names = (users: object[], managerIds: string[]) => jobManagerDisplayName({ managerIds }, { managers, users: users as never, organizationId: 'org-1' })
  assert.equal(names([person('kim', 'org-1'), person('eve', 'org-2')], ['kim', 'eve']), 'kim Lee, eve Lee')
  assert.equal(names([person('kim', 'org-1'), person('eve', 'org-2')], ['row-eve']), 'eve Lee', 'by the catalogue row the job stores')
  // Their level and status here count, as the people list has them.
  for (const here of [{ permissions: { operativeMode: true } }, { isActive: false }]) assert.equal(names([person('kim', 'org-1'), person('eve', 'org-2', here)], ['kim', 'row-eve']), 'kim Lee')
  // Somebody not on the list is not named by their account.
  assert.equal(names([person('kim', 'org-1')], ['kim', 'eve']), 'kim Lee')
})

test('1.122.0: job type label and colour', () => {
  assert.deepEqual(jobTypeDisplay({ jobType: 'CAT A' }), { label: 'CAT A', swatch: 'proj' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'CAT B' }), { label: 'CAT B', swatch: 'blue' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'smallWorks' }), { label: 'Small Works', swatch: 'sw' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'Maintenance' }), { label: 'Maintenance', swatch: 'amber' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'CAT A', customJobType: 'De-Carbonisation' }), { label: 'De-Carbonisation', swatch: 'teal' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'CAT A', customJobType: 'decarbonization' }), { label: 'Decarbonisation', swatch: 'teal' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'CAT A', customJobType: 'New Build' }), { label: 'New Build', swatch: 'violet' })
  assert.deepEqual(jobTypeDisplay({ jobType: 'regular' }), { label: 'regular', swatch: 'slate' })
  assert.deepEqual(jobTypeDisplay({ jobType: { rawValue: 'CAT B' } }), { label: 'CAT B', swatch: 'blue' })
  assert.deepEqual(jobTypeDisplay(null), { label: '', swatch: 'slate' })
  assert.equal(jobTypeSwatch('  new__build '), 'violet')
})

test('1.122.0: search reads the stored one-line address too; accents count', () => {
  const jobs = [
    { id: 'a', jobNumber: 'C646', siteName: 'Café', addressLine1: '1 High Street', townCity: 'London', siteAddress: '1 High Street, London', client: { name: 'Acme' } },
  ]
  assert.deepEqual(worksListSearch(jobs, 'street london').map((j) => j.id), ['a'])
  assert.deepEqual(worksListSearch(jobs, 'street, london').map((j) => j.id), ['a'])
  assert.deepEqual(worksListSearch(jobs, 'cafe').map((j) => j.id), [])
  assert.deepEqual(worksListSearch(jobs, 'CAFÉ').map((j) => j.id), ['a'])
  assert.deepEqual(worksListSearch(null, 'x'), [])
})

test('1.122.0: every contract case is JSON (what iOS passes) and gives the same answer twice', () => {
  const first = JSON.stringify(worksCardContractCases())
  assert.equal(JSON.stringify(worksCardContractCases()), first)
  for (const entry of JSON.parse(first) as Array<{ args: unknown[] }>) assert.ok(Array.isArray(entry.args))
})

test('worksCards: a whole list in one go shows what each card shows on its own', () => {
  const cases = worksCardContractCases()
  const lists = cases.filter((entry) => entry.call === 'worksCards')
  assert.equal(lists.length, 3)
  for (const { name, args, expected } of lists) {
    const { jobs, roster, now, timeZone } = args[0] as { jobs: Array<Record<string, unknown> | null>; roster: object; now: string; timeZone: string }
    assert.equal((expected as unknown[]).length, jobs.length)
    for (const zone of [timeZone, 'America/New_York']) {
      const cards = worksCards({ jobs, roster, now, timeZone: zone } as never)
      jobs.forEach((job, at) =>
        assert.deepEqual(cards[at], {
          status: jobWorkStatus(job as never, now, zone), progress: worksCardProgress(job as never, now, zone), deadline: worksCardDeadline(job as never, now, zone),
          type: jobTypeDisplay(job), managerName: jobManagerDisplayName(job, roster),
        }, `${name}, card ${at + 1}, ${zone}`))
    }
  }
  assert.deepEqual(worksCards({ jobs: null, roster: null, now: '2026-12-09', timeZone: 'Europe/London' }), [])
})

test('worksCards: the people are read once, not once per job', () => {
  let reads = 0
  const person = (id: string) => ({ id, firstName: 'Ada', surname: id, isActive: true, passwordSet: true, permissions: { manager: true }, get email() { reads += 1; return `${id}@example.test` } })
  const roster = () => ({ managers: [], users: [person('U1'), person('U2')], organizationId: null })
  const readsFor = (count: number) => {
    reads = 0
    worksCards({ jobs: Array.from({ length: count }, () => ({ managerIds: ['U2'] })), roster: roster(), now: '2026-12-09', timeZone: 'Europe/London' } as never)
    return reads
  }
  assert.equal(readsFor(200), readsFor(1))
})
