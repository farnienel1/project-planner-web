/**
 * Awaiting, Signed off, Exported and My Timesheets follow what other people do while the page is open: a list listens to
 * exactly the queries it loads, loads again when one changes on the server, and lets go of them when the page is left.
 */
import { beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FakeTimestamp, listening, loadWithFakeFirestore, refused, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

const { createLiveQueries, createReloadPace } = loadWithFakeFirestore<typeof import('./liveQueries.ts')>('../firebase/liveQueries.ts')
const { loadTimesheetQueueSheets, loadExportedTimesheetHistory, listPersonTimesheetStates } =
  loadWithFakeFirestore<typeof import('../timesheets/timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')

const SETTINGS = 'organizations/org-1/settings'
const at = (iso: string) => new FakeTimestamp(Date.parse(iso))
const sheet = (userId: string, more: Record<string, unknown> = {}) => ({
  userId,
  weekStart: at('2026-11-02T00:00:00Z'),
  weekStartKey: '2026-11-02',
  weekEndKey: '2026-11-08',
  operativeSignedAt: at('2026-11-08T18:00:00Z'),
  ...more,
})
const answer = (entry: (typeof listening)[number], { changes = 0, fromCache = false, hasPendingWrites = false } = {}) =>
  entry.next({ docs: [], docChanges: () => Array.from({ length: changes }), metadata: { fromCache, hasPendingWrites } })
const open = () => listening.filter((entry) => !entry.stopped)

beforeEach(() => {
  resetFirestore({
    [`${SETTINGS}/timesheet_u-1_100`]: sheet('u-1'),
    [`${SETTINGS}/timesheet_u-2_100`]: sheet('u-2', { exportedAt: at('2026-11-10T09:00:00Z') }),
  })
  signInAs('u-boss')
})

test('a list listens to the queries it loads, and only a change on the server loads it again', async () => {
  let told = 0
  const live = createLiveQueries(() => (told += 1))
  const load = live.load()
  const rows = await loadTimesheetQueueSheets({
    organizationId: 'org-1',
    userIds: ['u-1', 'u-2'],
    timeZone: 'Europe/London',
    recentRunStartDayKeys: ['2026-11-02'],
    read: load.read,
  })
  load.shown()
  assert.deepEqual(rows.map((row) => row.userId).sort(), ['u-1', 'u-2'])
  assert.deepEqual(open().map((entry) => entry.filters), [[['userId', 'in', ['u-1', 'u-2']]], [['weekStartKey', '==', '2026-11-02']]])

  const [people] = open()
  answer(people, { changes: 2 }) // The first answer is what the load already showed.
  assert.equal(told, 0)
  answer(people, { changes: 1, hasPendingWrites: true }) // This person's own save, on its way.
  assert.equal(told, 0)
  answer(people) // Saved.
  assert.equal(told, 1)
  answer(people, { changes: 1, fromCache: true }) // No signal: nothing the server said.
  assert.equal(told, 1)
  answer(people) // The signal is back.
  assert.equal(told, 2)
  answer(people)
  assert.equal(told, 2)
})

test('a load again keeps the same listeners; the queries of another tab are let go; leaving the page stops all', async () => {
  const live = createLiveQueries(() => undefined)
  const queue = async (userIds: string[]) => {
    const load = live.load()
    await loadTimesheetQueueSheets({ organizationId: 'org-1', userIds, timeZone: 'Europe/London', read: load.read })
    load.shown()
  }
  await queue(['u-1', 'u-2'])
  await queue(['u-1', 'u-2'])
  assert.equal(listening.length, 1)

  const exported = live.load()
  const rows = await loadExportedTimesheetHistory({ organizationId: 'org-1', users: [{ id: 'u-2', firstName: 'Test', surname: 'Two' } as never], read: exported.read })
  exported.shown()
  assert.ok(Array.isArray(rows))
  assert.equal(open().length, 1)
  assert.equal(open()[0].filters[0][0], 'exportedAt')

  live.stop()
  assert.equal(open().length, 0)
})

test('another company: the one before is let go at the switch, also when the new list cannot be loaded', async () => {
  const live = createLiveQueries(() => undefined)
  const queue = async (organizationId: string, answers = true) => {
    const load = live.load()
    await loadTimesheetQueueSheets({ organizationId, userIds: ['u-1'], timeZone: 'Europe/London', read: load.read })
    if (answers) load.shown()
  }
  await queue('org-1')
  live.stop()
  await queue('org-2', false)
  assert.deepEqual(open().map((entry) => entry.path), ['organizations/org-2/settings'])
  const hook = readFileSync(new URL('../../components/timesheets/useLiveTimesheetList.ts', import.meta.url), 'utf8')
  assert.match(hook, /useEffect\(\(\) => \(\) => list\.queries\.stop\(\), \[list, organizationId\]\)/)
})

test('a load that ends after the page was left, or after a newer load began, starts no listener', async () => {
  const live = createLiveQueries(() => undefined)
  const old = live.load()
  live.load()
  await listPersonTimesheetStates('org-1', ['u-1'], 400, 'latest', false, old.read)
  const left = live.load()
  live.stop()
  await listPersonTimesheetStates('org-1', ['u-1'], 400, 'latest', false, left.read)
  assert.equal(listening.length, 0)
})

test('a refused query is asked again by the next load', async () => {
  const live = createLiveQueries(() => undefined)
  const once = async () => {
    const load = live.load()
    await listPersonTimesheetStates('org-1', ['u-1'], 400, 'latest', false, load.read)
    load.shown()
  }
  await once()
  listening[0].error?.(Object.assign(new Error('refused'), { code: 'permission-denied' }))
  await once()
  assert.equal(listening.length, 2)
  assert.equal(refused.size, 0)
  assert.equal(store.size, 2)
})

test('changes that arrive together load the list once, and never while somebody presses the page or exports', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  try {
    let loads = 0
    const pace = createReloadPace(() => (loads += 1), { afterMs: 400, apartMs: 2000 })
    pace.changed()
    pace.changed()
    mock.timers.tick(400)
    assert.equal(loads, 1)
    pace.changed()
    mock.timers.tick(1000)
    assert.equal(loads, 1)
    mock.timers.tick(1000)
    assert.equal(loads, 2)

    mock.timers.tick(5000)
    pace.changed()
    pace.hold('pressed', true)
    pace.hold('busy', true)
    mock.timers.tick(5000)
    pace.hold('pressed', false)
    mock.timers.tick(5000)
    assert.equal(loads, 2)
    pace.hold('busy', false)
    mock.timers.tick(400)
    assert.equal(loads, 3)

    pace.changed()
    pace.stop()
    mock.timers.tick(5000)
    assert.equal(loads, 3)
  } finally {
    mock.timers.reset()
  }
})

test('every timesheet list asks its records through its live reader', () => {
  const screen = readFileSync(new URL('../../components/timesheets/TimesheetsScreen.tsx', import.meta.url), 'utf8')
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  const calls = (text: string, name: string) => text.split(`${name}(`).slice(1).map((rest) => rest.slice(0, rest.search(/\n\s*\}?\)/)))
  for (const text of [screen, hub]) {
    for (const name of ['loadTimesheetQueueSheets', 'loadExportedTimesheetHistory']) {
      const found = calls(text, name)
      assert.equal(found.length, 1, name)
      assert.match(found[0], /\bread,?$/, name)
    }
  }
  assert.match(hub, /listPersonTimesheetStates\(.*, read, \(\) => \{/)
})
