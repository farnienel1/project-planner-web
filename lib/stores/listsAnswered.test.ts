/** A screen says "none" only once the list has answered for the open company. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { jobAccessKnown, listAnswered } from './listsAnswered.ts'

test('an empty list is "none" only after its answer for the open company, or a failed read', () => {
  assert.equal(listAnswered(null, 'ORG-A'), false)
  assert.equal(listAnswered('ORG-A', 'ORG-A'), true)
  // The answer of the company left behind says nothing about the one opened now.
  assert.equal(listAnswered('ORG-B', 'ORG-A'), false)
  // A read that failed shows its error, not "Loading…" for ever.
  assert.equal(listAnswered(null, 'ORG-A', 'Failed to load projects'), true)
  assert.equal(listAnswered(null, undefined, 'Failed to load projects'), false)
})

test('the job lists and bookings are marked as loading before the first wait of their load', () => {
  for (const [file, loads] of [
    ['projectStore.ts', ['loadProjects: async', 'loadSmallWorks: async']],
    ['bookingStore.ts', ['loadBookings: async']],
    ['managerScheduleStore.ts', ['loadManagerSiteBookings: async']],
  ] as const) {
    const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
    for (const load of loads) {
      const start = source.lastIndexOf(load)
      assert.ok(start > 0, `${file}: ${load}`)
      const beforeWait = source.slice(start, source.indexOf('await ', start))
      assert.match(beforeWait, /loading: true/, `${file}: ${load}`)
    }
  }
})

test("an operative's jobs are known once their tasks and deadlines have answered too", () => {
  const all = { operative: true, roster: true, bookings: true, tasks: true, deadlines: true }
  assert.equal(jobAccessKnown(all), true)
  for (const missing of ['roster', 'bookings', 'tasks', 'deadlines']) assert.equal(jobAccessKnown({ ...all, [missing]: false }), false, missing)
  // A manager or admin reads every job: nothing of theirs waits for a task.
  assert.equal(jobAccessKnown({ ...all, operative: false, tasks: false, deadlines: false }), true)
})
