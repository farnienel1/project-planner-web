/** My Timesheets: "could not be read" is not "no timesheets". */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { listPersonTimesheetStates } = loadWithFakeFirestore<typeof import('./timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')

const sheet = { id: 'timesheet_u-1_1793577600', data: () => ({ userId: 'u-1', weekStart: new FakeTimestamp(Date.UTC(2026, 10, 2)), weekEnd: new FakeTimestamp(Date.UTC(2026, 10, 8)), weekStartKey: '2026-11-02', weekEndKey: '2026-11-08' }) }
const answer = (docs: Array<typeof sheet>, fromCache = false) => ({ docs, metadata: { fromCache, hasPendingWrites: false } })

/** The person's present id, then an earlier login: what each answers, in that order. */
async function list(own: () => unknown, earlier: () => unknown = () => answer([])) {
  resetFirestore()
  let unread = 0
  const answers = [own, earlier]
  const rows = await listPersonTimesheetStates('org-1', ['u-1', 'u-old'], 400, 'latest', false, (async () => answers.shift()!()) as never, () => {
    unread += 1
  })
  return [rows.length, unread]
}

test('a person without timesheets has none, and nothing is wrong', async () => {
  assert.deepEqual(await list(() => answer([])), [0, 0])
  assert.deepEqual(await list(() => answer([sheet])), [1, 0])
})

test('no connection says so, whether the browser gives an error or its own empty memory', async () => {
  assert.deepEqual(await list(() => answer([], true)), [0, 1])
  assert.deepEqual(await list(() => Promise.reject(Object.assign(new Error('no'), { code: 'unavailable' }))), [0, 1])
  assert.deepEqual(await list(() => answer([sheet], true)), [1, 1], 'what is there is shown, and it may not be all')
})

test('an earlier login the rules refuse costs nothing', async () => {
  const warn = console.warn
  console.warn = () => undefined
  try {
    assert.deepEqual(await list(() => answer([sheet]), () => Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' }))), [1, 0])
  } finally {
    console.warn = warn
  }
})
