/**
 * Point 35 of the owner's list, and the saved reports with the same fault: a new record whose answer is lost, through web's own code on the in-memory
 * Firestore. The leave days are never added twice, and nothing that may be saved is said to have failed.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { CLAIM_REPORT_NOT_SAVED_MESSAGE, CLAIM_REPORT_UNKNOWN_MESSAGE } from '../canonical/index.ts'
import { loadWithFakeFirestore, refused, resetFirestore, serverSays, signInAs, store, weakSignal } from '../testing/firestoreFake.ts'

const { addAnnualLeaveAdjustment, leaveAdjustmentAnswer } = loadWithFakeFirestore<typeof import('../annualLeave/leaveAdjustments.ts')>('../annualLeave/leaveAdjustments.ts')
const { saveOvertimeReport } = loadWithFakeFirestore<typeof import('../overtime/overtimeData.ts')>('../overtime/overtimeData.ts')
const { savePayeClaimReport } = loadWithFakeFirestore<typeof import('../payeClaims/payeClaimsData.ts')>('../payeClaims/payeClaimsData.ts')
const { submitFileReport } = loadWithFakeFirestore<typeof import('../fileReports/fileReportService.ts')>('../fileReports/fileReportService.ts')
const { saveNewRecord } = loadWithFakeFirestore<typeof import('./newRecordWrite.ts')>('../firebase/newRecordWrite.ts')

const ORG = 'org-1'
const ADJUSTMENTS = `organizations/${ORG}/annualLeaveAdjustments`
const REPORTS = `organizations/${ORG}/payeClaimReports`
const OVERTIME_REPORTS = `organizations/${ORG}/overtimeReports`
const FILE_REPORTS = `organizations/${ORG}/fileReports`
const admin = { id: 'u-admin', email: 'ann@site.example', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User
const other = { ...admin, id: 'u-bea', email: 'bea@site.example', firstName: 'Bea' } as User
const sam = { id: 'u-sam', email: 'sam@site.example', firstName: 'Sam', surname: 'Lee', role: 'operative', isActive: true, permissions: { operativeMode: true }, formerUserIds: [] } as unknown as User
const inside = (path: string) => [...store.entries()].filter(([key]) => key.startsWith(`${path}/`)).map(([, data]) => data)
const adjust = (days: number, onLater?: (save: unknown) => boolean) =>
  addAnnualLeaveAdjustment({ organizationId: ORG, subject: sam, actor: admin, users: [admin, other, sam], days, reason: 'Long service', yearKey: '2026-04-01', onLater })
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
/** No answer within the wait (15 s, here at once); `back()`: the signal returns, and with it the answers. */
const noAnswer = () => {
  let release = () => undefined as void
  weakSignal.held = new Promise((resolve) => { release = resolve })
  const real = globalThis.setTimeout
  globalThis.setTimeout = ((run: () => void, ms?: number) => real(run, ms === 15_000 ? 1 : ms)) as typeof setTimeout
  return async () => {
    globalThis.setTimeout = real
    release()
    await settle()
    weakSignal.held = null
  }
}

beforeEach(() => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  signInAs('u-admin')
})

test('the answer is lost and the days are saved: the form says so, once, and every other admin is told once', async () => {
  weakSignal.lostAnswers = 1
  assert.equal((await adjust(2)).outcome, 'saved')
  await settle()
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2])
  assert.deepEqual(inside(`organizations/${ORG}/notifications`).map((row) => row.userId), ['u-bea'])
  assert.equal((await adjust(2)).outcome, 'saved', 'the same days again, on purpose, are a second adjustment')
  assert.equal(inside(ADJUSTMENTS).length, 2)
})

test('the answer is lost and the server cannot be reached: not known yet, and pressing again adds nothing', async () => {
  weakSignal.lostAnswers = 1
  serverSays.set(ADJUSTMENTS, 'unavailable')
  assert.equal((await adjust(2)).outcome, 'unknown')
  // Back on a better signal: the second write of the same document is refused by the rules, as it is there already.
  serverSays.clear()
  weakSignal.lostAnswers = 1
  assert.equal((await adjust(2)).outcome, 'saved')
  await settle()
  assert.equal(inside(ADJUSTMENTS).length, 1)
  assert.equal(inside(`organizations/${ORG}/notifications`).length, 1)
})

test('other days typed after an unknown answer: the first press was saved, and the form is told which', async () => {
  weakSignal.lostAnswers = 1
  serverSays.set(ADJUSTMENTS, 'unavailable')
  await adjust(2)
  serverSays.clear()
  const [path] = [...store.keys()].filter((key) => key.startsWith(`${ADJUSTMENTS}/`))
  refused.add(path)
  assert.deepEqual(await adjust(3), { outcome: 'otherSaved', storedDays: 2 })
  await settle()
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2])
  assert.match(String(inside(`organizations/${ORG}/notifications`)[0].message), /\+2 days/, 'the admins hear of what was saved')
  assert.equal((await adjust(3)).outcome, 'saved', 'a new adjustment afterwards')
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days).sort(), [2, 3])
})

test('the server says it is not there: not saved, and a new press is a new document', async () => {
  resetFirestore({})
  const taken = globalThis.crypto.randomUUID().toUpperCase()
  resetFirestore({})
  refused.add(`${ADJUSTMENTS}/${taken}`)
  assert.equal((await adjust(2)).outcome, 'notSaved')
  assert.equal(inside(ADJUSTMENTS).length, 0)
  assert.equal((await adjust(2)).outcome, 'saved')
  assert.equal((await adjust(0)).outcome, 'notSaved', 'the rulebook refuses no days')
})

test('no answer in time is not known yet; the late answer is told once, and shown it makes the next press a new one', async () => {
  const back = noAnswer()
  const later: string[] = []
  const press = () => saveNewRecord({ form: 'f', collectionPath: ADJUSTMENTS, sent: { userId: 'u-sam', days: 1 }, extra: {}, readBy: { field: 'userId', value: 'u-sam' }, onLater: (result) => later.push(result.outcome) > 0 })
  const first = await press()
  assert.equal(first.outcome, 'unknown')
  const second = await press()
  assert.equal(second.id, first.id, 'the same document')
  await back()
  assert.deepEqual(later, ['saved', 'saved'])
  assert.equal(inside(ADJUSTMENTS).length, 1)
  assert.notEqual((await press()).id, first.id, 'shown, so the next one is new')
})

test('days whose late answer nobody saw: the next press gets it and adds nothing, and the one after is new', async () => {
  const back = noAnswer()
  assert.equal((await adjust(2, () => false)).outcome, 'unknown')
  await back()
  assert.deepEqual(await adjust(2), { outcome: 'saved', storedDays: 2, kept: true })
  await settle()
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2])
  assert.equal(inside(`organizations/${ORG}/notifications`).length, 1)
  await adjust(2)
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2, 2], 'on purpose, after it was shown')
})

test('other days on the next press: they are told what was saved, and nothing is added', async () => {
  const back = noAnswer()
  await adjust(2)
  await back()
  assert.deepEqual(await adjust(3), { outcome: 'otherSaved', storedDays: 2, kept: true })
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2])
  assert.equal((await adjust(3)).outcome, 'saved')
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2, 3])
})

test('the open form showed the late answer: the same days again are a second adjustment', async () => {
  const back = noAnswer()
  const later: unknown[] = []
  await adjust(2, (save) => later.push(save) > 0)
  await back()
  assert.deepEqual(later, [{ outcome: 'saved', storedDays: 2 }])
  await adjust(2)
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2, 2])
})

test('however much later: the next press gets the kept answer, adds nothing and says so', async (t) => {
  const back = noAnswer()
  await adjust(2)
  await back()
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 8 * 60 * 60_000)
  const save = await adjust(2)
  assert.deepEqual(save, { outcome: 'saved', storedDays: 2, kept: true })
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2])
  const sent = { days: 2, reason: 'Long service' }
  assert.deepEqual(leaveAdjustmentAnswer({ save, sent, now: { open: true, saving: true, ...sent } }), {
    closes: true,
    error: null,
    note: 'Your earlier try was saved (+2 days). Nothing was added now. To add more, make a new adjustment.',
  })
  await adjust(2)
  assert.deepEqual(inside(ADJUSTMENTS).map((row) => row.days), [2, 2], 'on purpose, after it was told')
})

test('the first press is answered while the second still waits: what is known is told, though the server cannot be looked at', async () => {
  const signal = () => {
    let release = () => undefined as void
    weakSignal.held = new Promise((resolve) => { release = resolve })
    return () => release()
  }
  const press = (timeoutMs?: number) =>
    saveNewRecord({ form: 'g', collectionPath: ADJUSTMENTS, sent: { userId: 'u-sam', days: 1 }, extra: {}, readBy: { field: 'userId', value: 'u-sam' }, timeoutMs, onLater: () => false })
  const answerFirst = signal()
  assert.equal((await press(5)).outcome, 'unknown')
  const answerSecond = signal()
  const waiting = press()
  await settle()
  answerFirst()
  await settle()
  weakSignal.lostAnswers = 1
  serverSays.set(ADJUSTMENTS, 'unavailable')
  answerSecond()
  assert.equal((await waiting).outcome, 'saved')
  weakSignal.held = null
})

test('the form: a saved answer closes it, unless something else is typed in it by now', () => {
  const sent = { days: 2, reason: 'Long service' }
  const now = { open: true, saving: false, ...sent }
  const saved = { outcome: 'saved', storedDays: 2 } as const
  const typed = 'Your earlier try was saved (+2 days). What is in the form now is not added yet: press Save adjustment to add it too.'
  assert.deepEqual(leaveAdjustmentAnswer({ save: saved, sent, now, late: true }), { closes: true, error: null, note: null })
  for (const other of [{ days: 3 }, { reason: 'Unpaid day' }]) {
    assert.deepEqual(leaveAdjustmentAnswer({ save: saved, sent, now: { ...now, ...other }, late: true }), { closes: false, error: null, note: typed })
  }
  assert.deepEqual(leaveAdjustmentAnswer({ save: saved, sent, now: { ...now, saving: true, days: 3 } }), { closes: false, error: null, note: typed }, 'typed while it was saving')
  assert.equal(leaveAdjustmentAnswer({ save: saved, sent, now: { ...now, saving: true, days: 3 }, late: true }), null, 'the press under way brings its own answer')
  assert.deepEqual(leaveAdjustmentAnswer({ save: saved, sent, now: { ...now, open: false, days: 3 }, late: true }), { closes: true, error: null, note: null })
  assert.equal(leaveAdjustmentAnswer({ save: { outcome: 'otherSaved', storedDays: 1 }, sent, now })?.closes, true)
  assert.deepEqual(leaveAdjustmentAnswer({ save: { outcome: 'notSaved' }, sent, now }), { closes: false, error: 'That adjustment could not be saved.', note: null })
})

const report = (userName = 'Sam Lee') =>
  savePayeClaimReport({ organizationId: ORG, kind: 'expense', userId: 'u-sam', userName, companyName: 'Site Ltd', currency: 'GBP', rangeStart: '2026-12-01', rangeEnd: '2026-12-15', items: [] })

test('a saved report whose answer is lost is made, and never made twice', async () => {
  signInAs('u-sam')
  weakSignal.lostAnswers = 1
  const made = await report()
  assert.ok(store.has(`${REPORTS}/${made.id}`))
  weakSignal.lostAnswers = 1
  serverSays.set(REPORTS, 'unavailable')
  await assert.rejects(report(), { message: CLAIM_REPORT_UNKNOWN_MESSAGE })
  serverSays.clear()
  await report()
  assert.equal(inside(REPORTS).length, 2, 'the two reports, not three')
})

test('a report the server says is not there could not be made', async () => {
  signInAs('u-sam')
  const next = globalThis.crypto.randomUUID().toUpperCase()
  resetFirestore({})
  refused.add(`${REPORTS}/${next}`)
  await assert.rejects(report('Jo Lee'), { message: CLAIM_REPORT_NOT_SAVED_MESSAGE })
})

test('a file report by somebody who may not read it back is not known, never failed, and again is the same document', async () => {
  signInAs('u-sam')
  const send = () =>
    submitFileReport({ organizationId: ORG, storagePath: `organizations/${ORG}/a/b.pdf`, surface: 'deadline', parentId: 'D-1', fileName: 'b.pdf', reason: 'other', details: '', reportedByUserId: 'u-sam' })
  const first = globalThis.crypto.randomUUID().toUpperCase()
  resetFirestore({})
  serverSays.set(`${FILE_REPORTS}/${first}`, 'permission-denied')
  weakSignal.lostAnswers = 1
  assert.equal(await send(), 'unknown')
  weakSignal.lostAnswers = 1
  assert.equal(await send(), 'unknown')
  assert.equal(inside(FILE_REPORTS).length, 1)
  assert.equal(await send(), 'sent')
  assert.equal(inside(FILE_REPORTS).length, 1)
})

const overtimeReport = () => saveOvertimeReport({ organizationId: ORG, person: sam, companyName: 'Site Ltd', rangeStart: '2026-12-01', rangeEnd: '2026-12-15', lines: [] })
const fileReport = (details = '') =>
  submitFileReport({ organizationId: ORG, storagePath: `organizations/${ORG}/a/late.pdf`, surface: 'deadline', parentId: 'D-1', fileName: 'late.pdf', reason: 'other', details, reportedByUserId: 'u-sam' })

for (const [name, path, press] of [
  ['a price work or expenses report', REPORTS, () => report('Late Lee')],
  ['an overtime report', OVERTIME_REPORTS, overtimeReport],
] as const) {
  test(`${name} saved after the wait: generated again as told it is the same one, and after that a new one`, async () => {
    signInAs('u-sam')
    const back = noAnswer()
    await assert.rejects(press(), { message: CLAIM_REPORT_UNKNOWN_MESSAGE })
    await back()
    assert.equal(inside(path).length, 1)
    const again = await press()
    assert.ok(store.has(`${path}/${again.id}`))
    assert.equal(inside(path).length, 1, 'never saved twice')
    assert.notEqual((await press()).id, again.id)
    assert.equal(inside(path).length, 2, 'on purpose, after it was shown')
  })
}

test('a file report sent after the wait: sent again it is the same one, and other words are another report', async () => {
  signInAs('u-sam')
  const back = noAnswer()
  assert.equal(await fileReport(), 'unknown')
  await back()
  assert.equal(await fileReport('The wrong job'), 'sent')
  assert.equal(inside(FILE_REPORTS).length, 2)
  assert.equal(await fileReport(), 'sent')
  assert.equal(inside(FILE_REPORTS).length, 2, 'never made twice')
})
