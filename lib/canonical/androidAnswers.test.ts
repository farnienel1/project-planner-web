import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index'
import { HANDOVER, HANDOVER_ROSTER, LEAVE_REQUESTS, LEAVE_ROSTER, LOGO_BOXES, NO_COMPANY_LEFT_ALONE, NO_COMPANY_ROSTER, WAIT_NOTES } from './androidAnswers.samples'

const answers = <I, O>(cases: ReadonlyArray<readonly [string, I]>, ask: (input: I) => O) => Object.fromEntries(cases.map(([name, input]) => [name, ask(input)]))
const ids = (rows: ReadonlyArray<{ id: string }>) => rows.map((row) => row.id)

test('P175: a calendar year either side of today, also in a year with a 29 February', () => {
  assert.deepEqual(R.dateOverviewPickerRange('2026-12-26'), { first: '2025-12-26', last: '2027-12-26' })
  // 365 days on from here is a day short.
  assert.deepEqual(R.dateOverviewPickerRange('2027-12-26'), { first: '2026-12-26', last: '2028-12-26' })
  assert.equal(R.addCalendarDayKeys('2027-12-26', 365), '2028-12-25')
  assert.deepEqual(R.dateOverviewPickerRange('2028-02-29'), { first: '2027-02-28', last: '2029-02-28' })
  assert.equal(R.addCalendarYearsToDayKey('2028-02-29', 4), '2032-02-29')
  assert.equal(R.addCalendarYearsToDayKey('2026-01-31', 0), '2026-01-31')
  assert.deepEqual([R.addCalendarYearsToDayKey('2026-02-30', 1), R.dateOverviewPickerRange('2026-13-01')], ['', null])
  assert.deepEqual([R.dateOverviewPickerRange(''), R.addCalendarYearsToDayKey('today', 1), R.addCalendarYearsToDayKey('2026-12-26', 0.5)], [null, '', ''])
})

test('P465: what the phones say while the warnings are being read', () => {
  assert.deepEqual(answers(WAIT_NOTES, R.warningsWaitNote), {
    'a saved list, the server silent for ten seconds': { kind: 'weakSignal', text: 'Weak signal — showing saved warnings. Last updated 24 Nov 2026, 14:05' },
    'a saved list, not ten seconds yet': { kind: 'updating', text: 'Updating warnings… Last updated 24 Nov 2026, 14:05' },
    'a saved list, the scan itself is slow': { kind: 'updating', text: 'Updating warnings… Last updated 24 Nov 2026, 14:05' },
    'nothing saved, the server silent': { kind: 'weakSignal', text: 'Weak signal — still loading. Warnings appear when the connection catches up.' },
    'nothing saved, just opened': { kind: 'updating', text: '' },
    'a saved list whose time cannot be read': { kind: 'weakSignal', text: 'Weak signal — showing saved warnings.' },
    'Refresh was tapped': { kind: 'updating', text: 'Updating warnings… Last updated 24 Nov 2026, 14:05' },
    'Refresh was tapped after a finished scan': { kind: 'updating', text: '' },
    offline: { kind: 'none', text: '' },
    'the live scan is done': { kind: 'none', text: '' },
  })
  assert.deepEqual([R.WARNINGS_WEAK_SIGNAL_SECONDS, R.WARNINGS_WAIT_RECHECK_SECONDS], [10, 1])
  assert.deepEqual(R.WARNINGS_LOADING_COPY, {
    loading: 'Loading warnings…', refreshing: 'Scanning for warnings…',
    body: 'Warnings appear once bookings, people, annual leave and settings have loaded.',
  })
})

test('the website’s own words, unchanged', () => {
  assert.deepEqual(R.WARNINGS_SCANNING_COPY, { title: 'Scanning for warnings…', body: 'Keep this screen open until results appear.' })
  assert.deepEqual(R.COMPANY_LOGO_COPY, {
    title: 'Company logo', upload: 'Upload logo', clearSelection: 'Clear selection', remove: 'Remove logo',
    footer: 'JPEG, PNG or PDF up to 5 MB. Shown on Home and the Site Audit report header.',
    unreadable: 'Could not load this file. Try a JPEG or PNG image.',
    previewFailed: 'Could not load image preview.',
    saveFailed: 'Could not save company details.',
  })
})

test('P530 (a): the phones’ logo box', () => {
  assert.deepEqual(answers(LOGO_BOXES, (input) => Object.values(R.companyLogoBox(input)).join(':')), {
    'no logo': 'empty:', 'a picture': 'picture:', 'a picture that did not load': "failed:Couldn't load", 'a PDF': 'pdf:PDF logo',
    'a PDF is never tried, so never failed': 'pdf:PDF logo', '".pdf" after the "?" only': 'picture:', 'a stray "%"': 'pdf:PDF logo',
    'an address that is not opened': 'empty:',
  })
})

test('the approver’s leave list: the queue, latest first day on top', () => {
  const [boss, , , lee] = LEAVE_ROSTER as never as Array<{ id: string; role: R.StaffAccountRole }>
  assert.deepEqual(ids(R.leaveDecisionList(boss, LEAVE_REQUESTS, LEAVE_ROSTER as never)), ['late', 'late too', 'cancel', 'early', 'no day'])
  assert.deepEqual(ids(R.leaveDecisionList(lee, LEAVE_REQUESTS, LEAVE_ROSTER as never)), ['late too', 'cancel', 'early', 'no day'])
  // The same requests as the queue, and the input is left as it was.
  assert.deepEqual(ids(R.leaveDecisionQueue(boss, LEAVE_REQUESTS, LEAVE_ROSTER as never)), ['early', 'late', 'cancel', 'no day', 'late too'])
  assert.equal(LEAVE_REQUESTS[0].id, 'early')
  assert.deepEqual(R.leaveDecisionList(null, null, null), [])
})

test('P950: Super Admin is not offered to, nor passed on to, somebody whose account names no company', () => {
  const here = { organizationId: 'ORG' }
  const both = (options?: { organizationId?: unknown }, roster = NO_COMPANY_ROSTER) =>
    [ids(R.superAdminSuccessors(roster as never, 'me', options)), ids(R.superAdminPromotable(roster as never, 'me', options))]
  // Una, Uma and Uri: the app does not know that the account names none, or says it does name one. They stay.
  assert.deepEqual(both(here), [['ann', 'una'], ['uma', 'uri']])
  // An app that does not say it (before 1.197.0), or gives no company: as before.
  assert.deepEqual(both(here, NO_COMPANY_ROSTER.map((row) => ({ ...row, accountNamesNoCompany: undefined }))), [['ann', 'nia', 'una'], ['nat', 'uma', 'uri']])
  for (const options of [undefined, {}, { organizationId: null }, { organizationId: ' ' }]) assert.deepEqual(both(options), [['ann', 'nia', 'una'], ['nat', 'uma', 'uri']])

  const pass = (toUserId: string) => R.superAdminTransferWrites({ ...HANDOVER, roster: NO_COMPANY_ROSTER, toUserId } as never)
  for (const toUserId of ['nia', 'NIA', 'nat']) assert.equal(pass(toUserId), null, toUserId)
  for (const toUserId of ['ann', 'una', 'uma', 'uri', 'not-on-the-list']) assert.ok(pass(toUserId)!.some((write) => write.path === `users/${toUserId}`), toUserId)
})

test('P950: passing it on leaves every other account that names no company alone, so the change is not refused', () => {
  const paths = (roster: object[]) =>
    R.superAdminTransferWrites({ ...HANDOVER, toUserId: 'ann', previousCreatorUserId: 'old', roster } as never)!.map((write) => write.path)
  // Olga stays an admin through her membership here; Mark, an operative on this company's list, is made nothing by the mark on his account.
  assert.deepEqual(paths(NO_COMPANY_LEFT_ALONE), [
    'organizations/ORG', 'users/ann', 'users/ann/orgMemberships/ORG', 'users/me', 'users/me/orgMemberships/ORG', 'users/old/orgMemberships/ORG',
  ])
  // The one who passes it on writes their own account, also when it names no company.
  const mineToo = NO_COMPANY_LEFT_ALONE.map((row) => (row.id === 'me' ? { ...row, accountNamesNoCompany: true } : row))
  assert.deepEqual(paths(mineToo), paths(NO_COMPANY_LEFT_ALONE))
  // Not said by the app: as before.
  const unsaid = NO_COMPANY_LEFT_ALONE.map((row) => ({ ...row, accountNamesNoCompany: undefined }))
  for (const path of ['users/ann-2', 'users/old', 'users/mark', 'users/mark/orgMemberships/ORG']) assert.ok(paths(unsaid).includes(path), path)
})

test('1.197.0 of several accounts on one email the first of this company decides, and never the signed-in person again', () => {
  const admin = { role: 'admin', permissions: { adminAccess: true }, passwordSet: true, isActive: true }
  const me = { id: 'me', email: 'me@x.test', organizationId: 'ORG', ...admin }
  const at = (id: string, email: string, over = {}) => ({ id, email, organizationId: 'ORG', ...admin, ...over })
  const lists = (...roster: unknown[]) => [R.superAdminSuccessors, R.superAdminPromotable].map((list) => ids(list(roster as never, 'me', { organizationId: 'ORG' })))
  // The people list keeps an account that names no company: the person's good account is offered.
  assert.deepEqual(lists(at('old', 'ann@x.test', { accountNamesNoCompany: true }), me, at('ann', ' ANN@x.test'), at('me-2', 'Me@x.test')), [['ann'], []])
  // The kept account first: an older copy is never offered in its place, also when the kept one cannot take over.
  assert.deepEqual(lists(at('new', 'ann@x.test'), me, at('copy', 'ann@x.test'), at('new', 'ann@x.test')), [['new'], []])
  assert.deepEqual(lists(at('new', 'ann@x.test', { isActive: false }), me, at('copy', 'ann@x.test')), [[], []])
  const member = { role: 'operative', permissions: {} }
  assert.deepEqual(lists(at('new', 'ann@x.test', { ...member, isActive: false }), me, at('copy', 'ann@x.test', member)), [[], []])
})

test('1.197.0 a change of user type leaves a second account alone that names no company, and keeps its entry here', () => {
  const person = { id: 'ann', email: 'ann@x.test', organizationId: 'ORG', role: 'operative' }
  const roster = [{ id: 'old', email: 'ann@x.test', organizationId: 'ORG', accountNamesNoCompany: true }, { id: 'two', email: 'Ann@x.test', organizationId: 'ORG' }]
  const plan = R.accountTypeChangeWrites({ person, kind: 'admin', organizationId: 'ORG', roster, members: { old: 'operative' } })
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.deepEqual(plan.writes.filter((write) => write.kind === 'userProfile').map((write) => write.path), ['users/ann', 'users/two'])
  assert.deepEqual(plan.writes.find((write) => write.kind === 'organizationMember'), { path: 'organizations/ORG', kind: 'organizationMember', fields: { 'members.ann': 'admin', 'members.old': 'admin' } })
})

test('Super Admin is never offered to, nor passed on to, a ghost', () => {
  const here = { organizationId: 'ORG' }
  assert.deepEqual(ids(R.superAdminSuccessors(HANDOVER_ROSTER, 'me', here)), ['ann'])
  assert.deepEqual(ids(R.superAdminPromotable(HANDOVER_ROSTER, 'me', here)), ['bob', 'zoe'])
  // Without the open company, somebody of another one too, as `superAdminSuccessors`.
  assert.deepEqual(ids(R.superAdminPromotable(HANDOVER_ROSTER, 'me')), ['bob', 'elsewhere', 'zoe'])
  assert.deepEqual([R.superAdminPromotable(null, 'me'), R.superAdminPromotable(HANDOVER_ROSTER.filter((row) => 'ghost' in row), 'me', here)], [[], []])
  // Before 1.196.0 the first two were counted as active members and offered.
  assert.deepEqual(['ghost', 'invited-ghost', 'ghost-admin'].map((id) => R.rosterSegment(HANDOVER_ROSTER.find((row) => row.id === id)!)), ['active', 'active', 'active'])

  for (const toUserId of ['ghost', 'GHOST', 'ghost-admin']) assert.equal(R.superAdminTransferWrites({ ...HANDOVER, toUserId } as never), null, toUserId)
  assert.ok(R.superAdminTransferWrites({ ...HANDOVER, toUserId: 'ann' } as never))
  const change = (id: string, kind: 'admin' | 'manager' | 'operative') =>
    R.accountTypeChangeWrites({ person: HANDOVER_ROSTER.find((row) => row.id === id) as never, kind, organizationId: 'ORG' })
  for (const kind of ['admin', 'manager'] as const) assert.deepEqual(change('ghost', kind), { ok: false, reason: 'invalid', message: R.ACCOUNT_TYPE_GHOST_MESSAGE })
  assert.deepEqual([change('ghost', 'operative').ok, change('zoe', 'admin').ok], [true, true])
})
