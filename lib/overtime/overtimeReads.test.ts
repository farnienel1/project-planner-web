/** Rulebook 1.194.2 §25: when the lists behind a saved overtime report's check count as read, and Generate's one save. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OvertimeBookingInput, OvertimeReportReads } from '../canonical/index.ts'
import { FakeTimestamp, listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'
import { ALL_READ, OWNER_CASE_THEN, reportTimesCheck } from '../canonical/overtimeReportTimes.samples.ts'
import { overtimeReportCheck } from '../canonical/index.ts'
import { earlyReportQuestion, overtimeReportGenerator } from './reportGenerate.ts'
import { savedReportReads } from './savedReportReads.ts'

const { listenOvertimeReports, listenOvertimeRequests, listenPersonOvertimeBookings } = loadWithFakeFirestore<typeof import('./overtimeData.ts')>('../overtime/overtimeData.ts')

const doc = (id: string, data: Record<string, unknown>) => ({ id, exists: () => true, data: () => data })
/** An answer as the SDK gives it; `changes` 0 is one that only says the server has answered. */
const answer = (docs: ReturnType<typeof doc>[], fromCache: boolean, changes = docs.length) => ({
  docs,
  metadata: { fromCache, hasPendingWrites: false },
  docChanges: () => Array.from({ length: changes }),
})
const booking = (id: string) => doc(id, { id, operativeId: 'SAM', projectId: 'JOB-1', bookedBy: 'LEE', bookedByName: 'Lee', date: new FakeTimestamp(Date.UTC(2026, 10, 6, 9)), timeSlot: 'Custom hours', workStartTime: '06:15', workEndTime: '20:00', status: 'Confirmed' })

function listen(isOperative: boolean) {
  resetFirestore()
  const seen = { reads: null as Pick<OvertimeReportReads, 'bookings' | 'managerSiteBookings'> | null, rows: [] as OvertimeBookingInput[], given: 0, errors: 0 }
  listenPersonOvertimeBookings({
    organizationId: 'org', operativeIds: ['SAM', 'old-invite', 'SAM', ''], userIds: ['SAM'], isOperative, timeZone: 'Europe/London', jobs: [],
    onChange: (rows) => {
      seen.rows = rows
      seen.given += 1
    },
    onError: () => (seen.errors += 1),
    onReads: (reads) => (seen.reads = reads),
  })
  const [own, invite, manager] = listening
  assert.deepEqual(listening.map((row) => [row.path, row.filters[0][2]]), [['organizations/org/bookings', 'SAM'], ['organizations/org/bookings', 'old-invite'], ['organizations/org/managerSiteBookings', 'SAM']])
  return { seen, own, invite, manager }
}

test('the bookings are read once the server has answered for every id, not when the tab gives rows from its memory', () => {
  const { seen, own, invite, manager } = listen(false)
  own.next(answer([booking('b1')], true))
  assert.equal(seen.reads, null)
  assert.equal(seen.rows.length, 1)
  own.next(answer([booking('b1')], false, 0))
  assert.equal(seen.given, 1, 'an answer that changes nothing gives no rows again')
  assert.deepEqual(seen.reads, { bookings: 'reading', managerSiteBookings: 'reading' })
  invite.next(answer([], false))
  assert.deepEqual(seen.reads, { bookings: 'read', managerSiteBookings: 'reading' })
  manager.next(answer([], false))
  assert.deepEqual(seen.reads, { bookings: 'read', managerSiteBookings: 'read' })
  assert.deepEqual([seen.rows.length, seen.errors], [1, 0])
})

test('one id that cannot be read, or a day on no calendar, makes the list unread; an operative refused manager bookings has none', () => {
  const refused = Object.assign(new Error('no'), { code: 'permission-denied' })
  const one = listen(false)
  one.own.next(answer([booking('b1')], false))
  one.invite.error!(refused)
  one.manager.error!(refused)
  assert.deepEqual([one.seen.reads, one.seen.errors], [{ bookings: 'failed', managerSiteBookings: 'failed' }, 2])
  const operative = listen(true)
  operative.manager.error!(refused)
  assert.deepEqual([operative.seen.reads, operative.seen.errors], [{ bookings: 'reading', managerSiteBookings: 'read' }, 0])
  operative.manager.error!(new Error('offline'))
  assert.equal(operative.seen.reads?.managerSiteBookings, 'failed')
  const offCalendar = listen(false)
  offCalendar.own.next(answer([doc('b1', { id: 'b1', operativeId: 'SAM', date: { seconds: 9e13 }, timeSlot: 'Full Day', status: 'Confirmed' })], false))
  assert.deepEqual([offCalendar.seen.reads?.bookings, offCalendar.seen.errors], ['failed', 1])
  offCalendar.own.next(answer([booking('b1')], false))
  offCalendar.invite.next(answer([], false))
  assert.equal(offCalendar.seen.reads?.bookings, 'read')
})

test('the saved reports count as read once the server has answered, and as failed when it refuses', () => {
  resetFirestore()
  const states: string[] = []
  let rows: string[] = []
  listenOvertimeReports('org', 'SAM', (reports) => (rows = reports.map((report) => report.id)), (state) => states.push(state))
  assert.deepEqual([listening[0].path, listening[0].filters[0][2]], ['organizations/org/overtimeReports', 'SAM'])
  listening[0].next(answer([doc('r1', { userId: 'SAM' })], true))
  assert.deepEqual([rows, states], [['r1'], []], "the tab's own memory is shown, and is not read")
  listening[0].next(answer([doc('r1', { userId: 'SAM' })], false, 0))
  listening[0].error!(Object.assign(new Error('no'), { code: 'permission-denied' }))
  assert.deepEqual(states, ['read', 'failed'])
})

test('the overtime requests say when they are read, and when they cannot be', () => {
  resetFirestore()
  const states: string[] = []
  listenOvertimeRequests('org', 'SAM', () => undefined, undefined, (state) => states.push(state))
  listening[0].next(answer([], true))
  assert.deepEqual(states, [])
  listening[0].next(answer([], false))
  listening[0].error!(new Error('offline'))
  assert.deepEqual(states, ['read', 'failed'])
})

test('a report is never out of date while the lists with the ids of the person are missing, or when one of them fails', () => {
  // The booking stands on an id only the operatives rows know: without them no line is found, which alone reads as changed.
  const missing = reportTimesCheck([OWNER_CASE_THEN])
  const answers = (over: Partial<Parameters<typeof savedReportReads>[0]>) => {
    const reads = savedReportReads({
      organizationId: 'org',
      workingHours: { read: true, over: true },
      operatives: { loadedOrgId: 'org', error: null },
      roster: { loadedOrgId: 'org', error: null },
      bookings: 'read', managerSiteBookings: 'read', requests: 'read', reviews: 'read',
      waited: false,
      ...over,
    })
    return overtimeReportCheck({ ...missing, personIds: ['another-id'], reads })
  }
  assert.equal(answers({}), 'outOfDate')
  for (const list of ['operatives', 'roster'] as const) {
    for (const loadedOrgId of [null, undefined, 'other-org']) {
      assert.equal(answers({ [list]: { loadedOrgId, error: null } }), 'checking')
      assert.equal(answers({ [list]: { loadedOrgId, error: null }, waited: true }), 'unread')
      assert.equal(answers({ [list]: { loadedOrgId, error: 'refused' } }), 'unread')
    }
    // Loaded for this company: a later error of the same store changes nothing.
    assert.equal(answers({ [list]: { loadedOrgId: 'org', error: 'the skills failed' }, waited: true }), 'outOfDate')
  }
  const reads = (over: Partial<Parameters<typeof savedReportReads>[0]>) =>
    savedReportReads({ organizationId: 'org', workingHours: { read: true, over: true }, operatives: { loadedOrgId: 'org', error: null }, roster: { loadedOrgId: 'org', error: null }, bookings: 'read', managerSiteBookings: 'read', requests: 'read', reviews: 'read', waited: false, ...over })
  assert.deepEqual(reads({}), ALL_READ)
  assert.equal(reads({ workingHours: { read: false, over: true } }).workingHours, 'failed')
  assert.equal(reads({ workingHours: { read: false, over: false } }).workingHours, 'reading')
  assert.deepEqual([reads({ bookings: undefined }).bookings, reads({ bookings: undefined, waited: true }).bookings, reads({ bookings: 'read', waited: true }).bookings], ['reading', 'failed', 'read'])
})

test('Generate: a period that has ended saves at once; before that nothing is saved until "Generate anyway", and then once', async () => {
  let saves = 0
  let finish = () => undefined as void
  const work = () => {
    saves += 1
    return new Promise<void>((resolve) => (finish = resolve))
  }
  const ended = overtimeReportGenerator()
  assert.equal(ended.press({ about: 'sam/2026-10-26/2026-11-25', rangeEnd: '2026-11-25', todayKey: '2026-11-26' }, work), null)
  assert.equal(saves, 1)
  ended.press({ about: 'sam/2026-10-26/2026-11-25', rangeEnd: '2026-11-25', todayKey: '2026-11-26' }, work)
  assert.equal(saves, 1, 'a second press while it is being saved')
  finish()

  saves = 0
  const early = overtimeReportGenerator()
  const warning = early.press({ about: 'sam/2026-10-26/2026-11-25', rangeEnd: '2026-11-25', todayKey: '2026-11-25' }, work)
  assert.equal(warning?.confirm, 'Generate anyway')
  // The page redrawn for another range (past midnight on "Current PAYE payrun") or person: the question closes.
  assert.equal(earlyReportQuestion(warning, 'sam/2026-10-26/2026-11-25'), warning)
  assert.equal(earlyReportQuestion(warning, 'sam/2026-11-26/2026-12-25'), null)
  assert.equal(earlyReportQuestion(null, 'sam/2026-10-26/2026-11-25'), null)
  // Cancel is nothing more than closing the question.
  assert.equal(saves, 0)
  early.press({ about: 'sam/2026-10-26/2026-11-25', rangeEnd: '2026-11-25', todayKey: '2026-11-25' }, work)
  assert.equal(saves, 0)
  const first = early.anyway(work)
  void early.anyway(work)
  assert.equal(saves, 1, '"Generate anyway" pressed twice')
  finish()
  await first
  void early.anyway(work)
  assert.equal(saves, 2, 'a later report is a new one')
  finish()
})
