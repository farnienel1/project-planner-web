/** Contract fixtures for a save whose answer was lost (points 35 and 36). Plain JSON in; the expected answers are the rulebook's. */
import {
  annualLeaveAdjustmentSaveMessage,
  newRecordSaveOutcome,
  userDeleteLeftMessage,
  userDeleteLookBack,
  userDeleteStepOutcome,
  type NewRecordOutcome,
} from './lostAnswer'
import type { UserDeleteWrite } from './userDelete'

const SENT = { userId: 'U-9', days: 2, reason: 'Long service', yearKey: '2026-04-01', createdBy: 'U-1' }
const STORED = { ...SENT, createdAt: { seconds: 1798275600, nanoseconds: 0 }, updatedFrom: 'android' }

const MEMBERS: UserDeleteWrite = { op: 'update', path: 'organizations/org', deleteFields: ['members.U-9'] }
const ACCOUNT: UserDeleteWrite = { op: 'delete', path: 'users/U-9' }
const NAME: UserDeleteWrite = { op: 'delete', path: 'organizations/org/memberNames/U-9', optional: true }
const BOOKING: UserDeleteWrite = { op: 'delete', path: 'organizations/org/bookings/B-1' }
const TOMBSTONE: UserDeleteWrite = { op: 'set', path: 'organizations/org/deletedBookings/B-1', fields: { bookingId: 'B-1' }, serverTimestampFields: ['deletedAt'] }
const listed = (...ids: string[]) => ({ state: 'found' as const, fields: { members: Object.fromEntries(ids.map((id) => [id, 'operative'])) } })

export function lostAnswerCases(): Array<{ function: string; name: string; input: unknown; expected: unknown }> {
  const out: Array<{ function: string; name: string; input: unknown; expected: unknown }> = []
  const add = <T>(fn: string, name: string, input: T, run: (value: T) => unknown) =>
    out.push({ function: fn, name, input: JSON.parse(JSON.stringify(input)), expected: JSON.parse(JSON.stringify(run(input))) })
  for (const [name, read] of [
    ['there with what was sent', { state: 'found', fields: STORED }],
    ['there with other days: an earlier press', { state: 'found', fields: { ...STORED, days: 1 } }],
    ['the server says it is not there', { state: 'missing' }],
    ['the server does not show it', { state: 'refused' }],
    ['no answer', { state: 'unreached' }],
    ["there, but this device's own write is still unsent", { state: 'found', fields: STORED, unsent: true }],
  ] as const) add('newRecordSaveOutcome', name, { sent: SENT, read }, newRecordSaveOutcome)
  for (const outcome of ['saved', 'otherSaved', 'notSaved', 'unknown'] as NewRecordOutcome[]) {
    add('annualLeaveAdjustmentSaveMessage', outcome, { outcome, storedDays: -1.5 }, annualLeaveAdjustmentSaveMessage)
    add('annualLeaveAdjustmentSaveMessage', `${outcome}, other days typed since`, { outcome, storedDays: 2, typedSince: true }, annualLeaveAdjustmentSaveMessage)
    add('annualLeaveAdjustmentSaveMessage', `${outcome}, the kept answer to an earlier press`, { outcome, storedDays: 2, kept: true }, annualLeaveAdjustmentSaveMessage)
  }
  add('userDeleteLookBack', 'the optional ones are not looked at', [ACCOUNT, NAME, MEMBERS], userDeleteLookBack)
  add('userDeleteLookBack', 'nothing but an optional one', [NAME], userDeleteLookBack)
  for (const [name, looked] of [
    ['the account shows nothing, and the company no longer lists them', [{ write: ACCOUNT, read: { state: 'refused' } }, { write: MEMBERS, read: listed('U-1') }]],
    ['refused: they are still there', [{ write: ACCOUNT, read: listed('U-9') }, { write: MEMBERS, read: listed('U-1', 'U-9') }]],
    ['nothing can be seen', [{ write: ACCOUNT, read: { state: 'refused' } }]],
    ['one look got no answer', [{ write: ACCOUNT, read: { state: 'unreached' } }, { write: MEMBERS, read: listed('U-1') }]],
    ['a booking gone, with its tombstone', [{ write: BOOKING, read: { state: 'missing' } }, { write: TOMBSTONE, read: { state: 'found', fields: {} } }]],
    ['a booking still there', [{ write: BOOKING, read: { state: 'found', fields: {} } }, { write: TOMBSTONE, read: { state: 'missing' } }]],
  ] as Array<[string, Parameters<typeof userDeleteStepOutcome>[0]]>) add('userDeleteStepOutcome', name, looked, userDeleteStepOutcome)
  const left = { name: 'Sam Smith', gone: true, left: ['bookings', 'rosterRows', 'invitations'], outcome: 'notDone', reason: 'The server refused it', canPressAgain: false } as Parameters<typeof userDeleteLeftMessage>[0]
  for (const [name, extra] of [
    ['three things left, on another page', {}],
    ['the button is still there', { canPressAgain: true }],
    ['one thing, no reason', { left: ['invitations'], reason: null }],
    ['not known whether they went', { outcome: 'unknown', canPressAgain: true }],
    ['not known whether the account went', { gone: false, left: ['account', 'bookings'], outcome: 'unknown', canPressAgain: true }],
    ['the same, on another page', { gone: false, left: ['account', 'bookings'], outcome: 'unknown' }],
    ['nothing left', { left: [] }],
  ] as Array<[string, Partial<typeof left>]>) add('userDeleteLeftMessage', name, { ...left, ...extra }, userDeleteLeftMessage)
  return out
}
