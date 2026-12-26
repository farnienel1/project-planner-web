/** A save whose answer was lost: what the server's copy says became of it, and the words (points 35 and 36). */
import assert from 'node:assert/strict'
import test from 'node:test'
import * as bundle from './bundleEntry'
import {
  annualLeaveAdjustmentSaveMessage,
  ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE,
  CLAIM_REPORT_UNKNOWN_MESSAGE,
  FILE_REPORT_UNKNOWN_MESSAGE,
  newRecordSaveOutcome,
  USER_DELETE_LOOK_BACK_LIMIT,
  userDeleteLeftMessage,
  userDeleteLookBack,
  userDeleteStepOutcome,
  userDeleteWrites,
  type ServerCopy,
  type UserDeleteWrite,
} from './index'

const found = (fields: Record<string, unknown> = {}): ServerCopy => ({ state: 'found', fields })
const missing: ServerCopy = { state: 'missing' }
const refused: ServerCopy = { state: 'refused' }
const unreached: ServerCopy = { state: 'unreached' }

test('a new record: there is saved, not there is not saved, and no answer is never a failure', () => {
  const sent = { userId: 'U-1', days: 2, reason: 'Long service', counted: true, createdAt: { server: 'time' }, lines: [1], note: null }
  const stored = { userId: 'U-1', days: 2, reason: 'Long service', counted: true, createdAt: { seconds: 5 }, lines: [], updatedFrom: 'web' }
  assert.equal(newRecordSaveOutcome({ sent, read: found(stored) }), 'saved', 'times, lists and what the app does not compare are left out')
  assert.equal(newRecordSaveOutcome({ sent, read: found({ ...stored, days: 1 }) }), 'otherSaved')
  assert.equal(newRecordSaveOutcome({ sent, read: found({ ...stored, days: '2' }) }), 'otherSaved', 'text is not a number')
  assert.equal(newRecordSaveOutcome({ sent, read: missing }), 'notSaved')
  for (const read of [refused, unreached, { ...found(stored), unsent: true }, { ...missing, unsent: true }]) {
    assert.equal(newRecordSaveOutcome({ sent, read }), 'unknown', JSON.stringify(read))
  }
})

test('the words: "failed" or "could not" only when the server says it is not there', () => {
  assert.equal(annualLeaveAdjustmentSaveMessage({ outcome: 'saved' }), null)
  assert.equal(annualLeaveAdjustmentSaveMessage({ outcome: 'notSaved' }), 'That adjustment could not be saved.')
  assert.equal(annualLeaveAdjustmentSaveMessage({ outcome: 'unknown' }), ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE)
  assert.equal(
    annualLeaveAdjustmentSaveMessage({ outcome: 'otherSaved', storedDays: 2 }),
    'Your earlier try was saved (+2 days). What you entered now was not added. To change it, make a new adjustment.'
  )
  assert.equal(
    annualLeaveAdjustmentSaveMessage({ outcome: 'otherSaved', storedDays: undefined }),
    'Your earlier try was saved. What you entered now was not added. To change it, make a new adjustment.'
  )
  assert.equal(
    annualLeaveAdjustmentSaveMessage({ outcome: 'saved', storedDays: 2, kept: true }),
    'Your earlier try was saved (+2 days). Nothing was added now. To add more, make a new adjustment.',
    'the same days may be meant a second time'
  )
  assert.equal(
    annualLeaveAdjustmentSaveMessage({ outcome: 'otherSaved', storedDays: 2, kept: true }),
    'Your earlier try was saved (+2 days). What you entered now was not added. To change it, make a new adjustment.'
  )
  for (const outcome of ['saved', 'otherSaved'] as const) {
    assert.equal(
      annualLeaveAdjustmentSaveMessage({ outcome, storedDays: 2, kept: true, typedSince: true }),
      'Your earlier try was saved (+2 days). What is in the form now is not added yet: press Save adjustment to add it too.'
    )
    assert.equal(
      annualLeaveAdjustmentSaveMessage({ outcome, storedDays: 2, typedSince: true }),
      'Your earlier try was saved (+2 days). What is in the form now is not added yet: press Save adjustment to add it too.'
    )
  }
  assert.equal(annualLeaveAdjustmentSaveMessage({ outcome: 'unknown', typedSince: true }), ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE)
  for (const words of [ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE, CLAIM_REPORT_UNKNOWN_MESSAGE, FILE_REPORT_UNKNOWN_MESSAGE]) {
    assert.doesNotMatch(words, /fail|could not|not saved/i)
  }
})

const role = { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: true }
const plan = (extra: Partial<Parameters<typeof userDeleteWrites>[0]> = {}) =>
  userDeleteWrites({
    orgId: 'org',
    user: { id: 'U-9', email: 'sam@example.test', role },
    actorUserId: 'U-1',
    platform: 'web',
    bookings: [{ id: 'B-1', operativeId: 'U-9', dateMs: Date.UTC(2027, 0, 5) }],
    operativeRows: [{ id: 'R-1', email: 'sam@example.test' }],
    invitations: [{ id: 'I-1', email: 'sam@example.test' }],
    nowIso: '2026-12-26T09:00:00.000Z',
    tz: 'Europe/London',
    ...extra,
  })
const looks = (writes: UserDeleteWrite[], read: (write: UserDeleteWrite) => ServerCopy) =>
  userDeleteStepOutcome(userDeleteLookBack(writes).map((write) => ({ write, read: read(write) })))
/** The server's copy once the write is saved, or as it was before. */
const after = (write: UserDeleteWrite): ServerCopy => (write.op === 'delete' ? missing : write.op === 'set' ? found(write.fields) : found({ members: { 'U-1': 'admin' } }))
const before = (write: UserDeleteWrite): ServerCopy => (write.op === 'set' ? missing : found({ members: { 'U-1': 'admin', 'U-9': 'operative' } }))

test('deleting a person: every step is told done or refused from the server, and an account that is gone may show nothing', () => {
  const steps = plan()
  assert.deepEqual(steps.map((step) => step.step), ['account', 'account', 'bookings', 'rosterRows', 'invitations'])
  for (const { step, writes } of steps) {
    assert.equal(looks(writes, after), 'done', step)
    assert.equal(looks(writes, before), 'notDone', step)
    assert.equal(looks(writes, () => unreached), 'unknown', step)
    assert.equal(looks(writes, () => refused), 'unknown', step)
  }
  const account = steps[1].writes
  const gone = (write: UserDeleteWrite) => (write.path.startsWith('users/') ? refused : after(write))
  assert.equal(looks(account, gone), 'done', 'the rules show nothing of the account; the company no longer lists them')
  assert.equal(looks(account, (write) => (write.path.startsWith('users/') ? refused : before(write))), 'notDone')
  assert.equal(looks(account, (write) => (write.path.endsWith('sam@example.test') ? unreached : after(write))), 'unknown', 'one look got no answer')
  assert.equal(looks(account, (write) => ({ ...after(write), unsent: true })), 'unknown', "this device's own unsent delete is not the server's answer")
  assert.equal(userDeleteStepOutcome([]), 'unknown')
})

test('what is looked at: what must be there, the first twenty of a long step', () => {
  const account = plan()[1].writes
  assert.ok(account.some((write) => write.path.includes('/memberNames/')))
  assert.ok(!userDeleteLookBack(account).some((write) => write.path.includes('/memberNames/')), 'an optional write says nothing')
  const optional: UserDeleteWrite[] = [{ op: 'delete', path: 'a/b', optional: true }]
  assert.deepEqual(userDeleteLookBack(optional), optional, 'a step of optional writes alone')
  const many = plan({ bookings: Array.from({ length: 60 }, (_, at) => ({ id: `B-${at}`, operativeId: 'U-9', dateMs: Date.UTC(2027, 0, 5) })) })[2].writes
  assert.equal(many.length, 120)
  assert.equal(userDeleteLookBack(many).length, USER_DELETE_LOOK_BACK_LIMIT)
})

test('what is left of a person who was deleted, only when something is left', () => {
  const says = (extra: Partial<Parameters<typeof userDeleteLeftMessage>[0]>) =>
    userDeleteLeftMessage({ name: 'Sam Smith', gone: true, left: ['bookings'], outcome: 'notDone', reason: 'The server refused it', canPressAgain: false, ...extra })
  assert.equal(says({ left: [] }), null)
  assert.equal(says({}), 'Sam Smith was deleted, but removing their future bookings failed: The server refused it. Check the schedule.')
  assert.equal(says({ left: ['invitations'], reason: null }), 'Sam Smith was deleted, but removing their invitation failed: the server refused it.')
  assert.equal(
    says({ left: ['bookings', 'bookings', 'rosterRows', 'invitations'], canPressAgain: true }),
    'Sam Smith was deleted, but removing their future bookings, their row in the Operatives and Managers lists and their invitation failed: The server refused it. Press Delete again to finish.'
  )
  assert.equal(says({ outcome: 'unknown', canPressAgain: true }), 'Sam Smith was deleted. It is not known yet whether their future bookings went too. Press Delete again to finish.')
  assert.equal(says({ left: ['account'], canPressAgain: true }), "Sam Smith was deleted, but removing their entry in the company's member list failed: The server refused it. Press Delete again to finish.")
  assert.equal(
    says({ gone: false, left: ['account', 'bookings'], outcome: 'unknown', canPressAgain: true }),
    'It is not known yet whether Sam Smith was deleted. Check your connection, then press Delete again: it carries on where it stopped.'
  )
  assert.equal(says({ gone: false, outcome: 'unknown', name: ' ' }), 'It is not known yet whether this person was deleted. Check your connection, then look for them in Manage Users.')
})

test('both phones get them', () => {
  for (const name of ['newRecordSaveOutcome', 'annualLeaveAdjustmentSaveMessage', 'userDeleteLookBack', 'userDeleteStepOutcome', 'userDeleteLeftMessage']) {
    assert.equal(typeof (bundle as unknown as Record<string, unknown>)[name], 'function', name)
  }
})
