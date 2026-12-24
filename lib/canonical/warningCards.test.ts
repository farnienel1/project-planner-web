// The Warnings cards, their Dismiss and the admins' notice (P63, P64).
import assert from 'node:assert/strict'
import test from 'node:test'

import * as R from './index.ts'

const entry = (bookingId: string, startMinutes: number, endMinutes: number) => ({
  bookingId, jobNumber: 'J-1', siteName: 'Station Road', locationLabel: 'J-1 Station Road', timeLabel: '', startMinutes, endMinutes, hoursLabel: '',
})
const clash = {
  kind: 'managerClash' as const, resolutionKey: 'mgr-clash-u-2026-11-17-0', personName: 'Pat Lee', dayKey: '2026-11-17',
  entries: [entry('A', 450, 600), entry('B', 450, 960)],
}

test('P64: an admin\'s clash reads "Admin booking clash" on the card, in the question and in the notice', () => {
  for (const [personLevel, title] of [['admin', 'Admin booking clash'], ['manager', 'Manager booking clash'], [undefined, 'Manager booking clash']] as const) {
    assert.equal(R.warningCard({ ...clash, personLevel }).title, title)
    const request = R.warningDismissRequest({ ...clash, personLevel })
    assert.equal(request.title, title)
    assert.ok(request.detail.includes(`: ${title}. `))
    assert.ok(R.warningRemovedNotice({ actorName: 'Jo', request }).message.includes(`${title.toLowerCase()} warning`))
  }
  assert.equal(R.clashWarningTitle('operativeClash', 'admin'), 'Operative booking clash')
})

test('P64: managerClashRows names the person\'s level', () => {
  const booking = (id: string, userId: string) => ({ id, userId, date: '2026-11-17T09:00:00Z', timeSlot: 'FULL_DAY', locationType: 'office', status: 'Confirmed' })
  const rows = R.managerClashRows({
    managerBookings: [booking('1', 'ADM'), booking('2', 'ADM'), booking('3', 'MGR'), booking('4', 'MGR')],
    bookings: [], jobs: [], operatives: [],
    users: [
      { id: 'ADM', role: 'admin', permissions: { adminAccess: true }, isActive: true, firstName: 'Ann' },
      { id: 'MGR', role: 'manager', permissions: { manager: true }, isActive: true, firstName: 'Bo' },
    ],
    day: R.DEFAULT_PAYROLL_POLICY, timeZone: 'Europe/London',
  } as never)
  assert.deepEqual(rows.map((row) => row.personLevel).sort(), ['admin', 'manager'])
})

test('P64: the overlap is "2.5h overlap", with its window', () => {
  assert.deepEqual(R.warningCard(clash).overlap, { text: '2.5h overlap', window: '07:30–10:00', peak: null })
})

test('P64: dismissing a clash resolves its own key and every pair, each once', () => {
  assert.deepEqual(R.clashDismissKeys({ resolutionKey: 'K' }), ['K'])
  const own = R.clashResolutionKey({ bookingAId: 'A', bookingBId: 'B' })
  assert.deepEqual(R.clashDismissKeys({ resolutionKey: own, pairs: [{ bookingAId: 'b', bookingBId: 'a' }] }), [own])
  assert.equal(
    R.clashDismissKeys({ resolutionKey: own, pairs: [{ bookingAId: 'A', bookingBId: 'B' }, { bookingAId: 'B', bookingBId: 'C' }] }).length,
    2
  )
})

test('P64: a key already resolved is left as stored; an unusable key writes nothing at all', () => {
  const input = { keys: ['K1', 'K2'], dismissedByUserId: 'me', platform: 'android' }
  assert.deepEqual(R.warningDismissWrites({ ...input, resolvedKeys: ['k1'] })?.map((write) => write.documentId), ['K2'])
  assert.deepEqual(R.warningDismissWrites({ ...input, resolvedKeys: ['k1', 'K2'] }), [])
  const [write] = R.warningDismissWrites(input) ?? []
  assert.equal(write.collection, 'warningResolutions')
  assert.equal(write.set.status, 'dismissed')
  assert.equal(write.set.updatedFrom, 'android')
  assert.deepEqual(write.serverTimeFields, ['resolvedAt', 'updatedAt'])
  assert.equal(R.warningDismissWrites({ ...input, keys: ['K1', 'a/b'] }), null)
  assert.equal(R.warningDismissWrites({ ...input, keys: [] }), null)
  assert.equal(R.warningDismissWrites({ ...input, dismissedByUserId: '' }), null)
})

test('P64: dismissing an expired qualification is keyed by its expiry day', () => {
  const input = { operativeId: 'OP', qualificationId: 'Q', expiryDayKey: '2026-11-01', dismissedByUserId: 'me', platform: 'ios' }
  const write = R.qualificationDismissWriteFields(input)
  assert.equal(write?.collection, 'dismissedWarnings')
  assert.equal(write?.documentId, R.qualificationDismissKey('OP', 'Q', '2026-11-01'))
  assert.notEqual(R.qualificationDismissWriteFields({ ...input, expiryDayKey: '2027-11-01' })?.documentId, write?.documentId)
  assert.equal(R.qualificationDismissWriteFields({ ...input, expiryDayKey: '' }), null)
  assert.equal(R.qualificationDismissWriteFields({ ...input, qualificationId: 'a/b' }), null)
})

test('P600: an expired qualification says who a Dismiss hides it for; one still to expire has nothing to dismiss', () => {
  const read = (daysUntilExpiry: number) => {
    const row = { id: 'q', title: 'Qualification', message: 'CSCS', daysUntilExpiry }
    const card = R.warningCard({ kind: 'qualification', row: row as never })
    return [card.note, card.dismissible]
  }
  assert.deepEqual(read(-1), ['Dismissing hides this for everyone until a new expiry date is saved.', true])
  assert.deepEqual(read(0), [null, false])
})

test('P64: one unbooked card per day; its Dismiss clears that day only', () => {
  const row = (id: string, dayKey: string, operativeName: string) => ({ id, dayKey, operativeName, missingHours: 8 })
  const days = R.unbookedWarningDays([row('k3', '2026-11-18', 'Bo'), row('k2', '2026-11-17', 'Cy'), row('k1', '2026-11-17', 'Ann')])
  assert.deepEqual(days.map((day) => [day.dayKey, day.dismiss.keys, day.card.sentenceText]), [
    ['2026-11-17', ['k1', 'k2'], '2 people are not booked on 17 November 2026.'],
    ['2026-11-18', ['k3'], '1 person is not booked on 18 November 2026.'],
  ])
  assert.deepEqual(R.unbookedWarningDays([]), [])
})

test('P63: the notice names the warning\'s first key and is the same on a retry', () => {
  const request = R.warningDismissRequest(clash)
  const notice = R.warningRemovedNotice({ actorName: '  ', request })
  assert.equal(notice.type, 'warning_removed')
  assert.equal(notice.title, 'Warning dismissed by Someone')
  assert.equal(notice.relatedId, clash.resolutionKey)
  assert.equal(notice.dedupeKey, `warningRemoved|${clash.resolutionKey}`)
  assert.deepEqual(R.warningRemovedNotice({ actorName: '', request }), notice)
})

test('P63: a clash that has grown is told again; a retry, in any key order or case, is not; no key gives no shared id', () => {
  const key = (keys: string[]) => R.warningRemovedNotice({ actorName: 'Jo', request: { kind: 'operativeClash', detail: '', keys } }).dedupeKey
  assert.equal(key(['A|B']), 'warningRemoved|a|b')
  assert.notEqual(key(['A|B']), key(['A|B', 'A|C', 'B|C']))
  assert.equal(key(['A|B', 'A|C', 'B|C']), key(['b|c', 'A|B', 'a|c', 'a|b']))
  assert.equal(key([]), null)
  assert.equal(key([' ']), null)
})

test('P63: the notice says "an" before a vowel and "a" otherwise', () => {
  const words = (kind: R.WarningDismissKind, label?: string) => R.warningRemovedNotice({ actorName: 'Jo', request: { kind, detail: '', label } }).message
  assert.match(words('operativeClash', 'Operative booking clash'), /^Jo dismissed an operative booking clash warning\./)
  assert.match(words('managerClash', 'Admin booking clash'), /^Jo dismissed an admin booking clash warning\./)
  assert.match(words('managerClash', 'Manager booking clash'), /^Jo dismissed a manager booking clash warning\./)
  assert.match(words('unbooked'), /^Jo dismissed an unbooked /)
})

test('P64: Dismiss writes a key once whatever its case, and never over an approval stored in the older pair order', () => {
  const input = { dismissedByUserId: 'me', platform: 'ios' }
  assert.deepEqual(R.warningDismissWrites({ ...input, keys: ['B|a', 'b|A', ' '] })?.map((write) => write.documentId), ['B|a'])
  const key = R.clashResolutionKey({ bookingAId: 'a1', bookingBId: 'B2' })
  const older = R.legacyClashPairKey('a1', 'B2')
  assert.notEqual(key, older)
  assert.deepEqual(R.warningDismissWrites({ ...input, keys: [key], resolvedKeys: [older] }), [])
  assert.equal(R.warningDismissWrites({ ...input, dismissedByUserId: '', keys: [key], resolvedKeys: [older] }), null)
})

test('P64: a leave clash with no clashes listed is still a card', () => {
  const row = { kind: 'leave_clash', title: '', dayKey: '2026-11-17', personName: 'Sam', leaveLabel: 'AM', message: 'Sam is booked.' }
  assert.deepEqual(R.warningCard({ kind: 'leave', row: row as never }).lines, [])
})
