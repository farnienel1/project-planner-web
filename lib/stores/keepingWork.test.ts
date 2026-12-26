/**
 * The owner's list of 26 December: work that got lost or overwritten, through web's own stores on the in-memory
 * Firestore. Each test fails on 1.186.0.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { HolidayBooking } from '../../types/index.ts'
import { FakeTimestamp, hidden, loadWithFakeFirestore, resetFirestore, signInAs, store, trouble, unreadable, writes } from '../testing/firestoreFake.ts'
import { LEAVE_DECISION_CLOSED_MESSAGE, RESEND_INVITATION_REFUSALS, resolveInviteEmailClaim } from '../canonical/index.ts'

type Data = Record<string, unknown>
const { useHolidayStore, mapHolidayBooking, leaveDecisionErrorText } =
  loadWithFakeFirestore<typeof import('./holidayStore.ts')>('../stores/holidayStore.ts')
const { saveTaxIds } = loadWithFakeFirestore<typeof import('../sensitiveProfile/taxIdsService.ts')>('../sensitiveProfile/taxIdsService.ts')
const settings = loadWithFakeFirestore<typeof import('../settings/organizationSettings.ts')>('../settings/organizationSettings.ts')

const ORG = 'ORG-1'
const at = (iso: string) => FakeTimestamp.fromDate(new Date(iso))

beforeEach(() => {
  resetFirestore()
  signInAs('u-actor')
})

// MARK: - 34: two managers decide the same leave

const LEAVE = `organizations/${ORG}/holidayBookings/H1`
function openLeave(over: Data = {}): HolidayBooking {
  store.set(LEAVE, {
    id: 'H1', organizationId: ORG, userId: 'OP', status: 'pending', timeSlot: 'FULL DAY',
    startDate: at('2027-01-04T00:00:00Z'), endDate: at('2027-01-05T00:00:00Z'), ...over,
  })
  return mapHolidayBooking('H1', store.get(LEAVE) as Data, ORG) as HolidayBooking
}
const decide = (booking: HolidayBooking, status: 'approved' | 'rejected') =>
  useHolidayStore.getState().decideBooking(ORG, booking, { status, approverUid: 'u-actor' })
const isClosed = (error: unknown) => leaveDecisionErrorText(error) === LEAVE_DECISION_CLOSED_MESSAGE

test('34: a request somebody else has just declined stays declined, and the second manager is told', async () => {
  const booking = openLeave()
  trouble.meanwhile.push(() => store.set(LEAVE, { ...store.get(LEAVE), status: 'rejected', approvedByUserId: 'M1' }))
  await assert.rejects(decide(booking, 'approved'), isClosed)
  assert.equal(store.get(LEAVE)?.status, 'rejected')
  assert.equal(writes.length, 0)
})

test('34: days the person changed meanwhile are not approved before the manager has seen them', async () => {
  const booking = openLeave()
  store.set(LEAVE, { ...store.get(LEAVE), startDate: at('2027-01-04T00:00:00Z'), endDate: at('2027-01-08T00:00:00Z') })
  await assert.rejects(decide(booking, 'approved'), isClosed)
  assert.equal(writes.length, 0)
  await decide(mapHolidayBooking('H1', store.get(LEAVE) as Data, ORG) as HolidayBooking, 'approved')
  assert.equal(store.get(LEAVE)?.status, 'approved')
})

test('34: a decision whose answer was lost is saved once and never called somebody else\'s', async () => {
  const booking = openLeave()
  trouble.lostAnswers = 1
  await decide(booking, 'approved')
  assert.equal(store.get(LEAVE)?.approvedByUserId, 'u-actor')
  assert.equal(writes.length, 1)
})

test('34: a cancellation somebody else refused is not removed; an open one is, also when the answer was lost', async () => {
  const asked = { status: 'approved', approvedByUserId: 'M1', cancellationRequestedByUserId: 'OP' }
  const booking = openLeave(asked)
  const cancel = (action: 'approveCancellation' | 'keepBooking') =>
    useHolidayStore.getState().decideCancellation(ORG, booking, { action, approverUid: 'u-actor' })
  store.set(LEAVE, { ...store.get(LEAVE), cancellationRequestedByUserId: null })
  await assert.rejects(cancel('approveCancellation'), isClosed)
  assert.ok(store.has(LEAVE))

  openLeave(asked)
  await cancel('keepBooking')
  assert.equal(store.get(LEAVE)?.cancellationRequestedByUserId, null)
  assert.equal(store.get(LEAVE)?.status, 'approved')

  openLeave(asked)
  trouble.lostAnswers = 1
  await cancel('approveCancellation')
  assert.ok(!store.has(LEAVE))
})

// MARK: - 43: Edit user saves only the tax number that was typed

test('43: a VAT number saved from a page opened before the person added their UTR keeps that UTR', async () => {
  const ids = 'users/SAM/private/taxIds'
  store.set('users/KIM', { id: 'KIM' })
  store.set('users/KIM/private/taxIds', { utrNumber: '1234567890', vatNumber: '' })
  await saveTaxIds('KIM', { vatNumber: 'GB1' }, 'u-actor')
  assert.deepEqual([store.get('users/KIM/private/taxIds')?.utrNumber, store.get('users/KIM/private/taxIds')?.vatNumber], ['1234567890', 'GB1'])
  // Also when they add it between the read and the write.
  store.set('users/SAM', { id: 'SAM' })
  trouble.meanwhile.push(() => store.set(ids, { utrNumber: '1234567890', vatNumber: '' }))
  assert.deepEqual(await saveTaxIds('SAM', { vatNumber: 'GB1' }, 'u-actor'), { utrNumber: '1234567890', vatNumber: 'GB1', source: 'private' })
  assert.equal(store.get(ids)?.utrNumber, '1234567890')
  // Taking one off is a change; a number still on the old user document is carried over with the first save.
  assert.equal((await saveTaxIds('SAM', { utrNumber: '' }, 'u-actor')).vatNumber, 'GB1')
  assert.equal(store.get(ids)?.utrNumber, '')
  store.set('users/ANN', { id: 'ANN', utrNumber: '55' })
  assert.deepEqual(await saveTaxIds('ANN', { vatNumber: 'GB2' }, 'u-actor'), { utrNumber: '55', vatNumber: 'GB2', source: 'private' })
})

// MARK: - 44: a settings page saves only what was changed on it

const COMPANY = `organizations/${ORG}`
const company = (over: Data = {}) => {
  store.set(COMPANY, { name: 'Acme', countryCode: 'GB', bankHolidayRegionId: 'GB-ENG-WLS', officeAddressLine1: '1 High St', officeCity: 'Leeds', officePostcode: 'LS1 1AA', currencyCode: 'GBP', ...over })
  return settings.organizationDetailsFromData(ORG, store.get(COMPANY) as Data)
}
/** The stand-in keeps a dotted key as it was sent; Firestore puts it in its map. */
const stored = () => {
  const out = structuredClone(store.get(COMPANY)) as Data
  for (const [key, value] of Object.entries(out).filter(([name]) => name.includes('.'))) {
    delete out[key]
    const path = key.split('.')
    let map = out
    for (const part of path.slice(0, -1)) map = (map[part] ??= {}) as Data
    map[path[path.length - 1]] = value
  }
  store.set(COMPANY, out)
  return out
}
/** A colleague's own save, landing while this page's save is on its way. */
const colleague = (change: (data: Data) => Data) => trouble.meanwhile.push(() => store.set(COMPANY, { ...stored(), ...change(stored()) }))
const saved = () => settings.organizationDetailsFromData(ORG, stored())

test('44: payment runs: a colleague\'s new payment date is kept when this page only changed the note', async () => {
  company({ invoicing: { paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates', paymentDates: [5, 20], paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }] } })
  const opened = saved().invoicing
  colleague((data) => ({ invoicing: { ...(data.invoicing as Data), paymentDates: [7, 20] } }))
  const now = await settings.saveInvoicingSettings(ORG, { ...opened, noteToUsers: 'Hand in by Monday' }, 'u-actor', null, opened)
  assert.deepEqual([saved().invoicing.paymentDates, saved().invoicing.noteToUsers], [['7', '20'], 'Hand in by Monday'])
  assert.deepEqual(now.paymentDates, ['7', '20'])
})

test('44: warnings: people two admins leave out are both left out', async () => {
  const opened = company({ warningDetection: { detectClashes: true, excludedUserIdsFromUnbookedWarnings: ['A', 'B'] } }).warningDetection
  colleague((data) => ({ warningDetection: { ...(data.warningDetection as Data), detectClashes: false, excludedUserIdsFromUnbookedWarnings: ['A', 'B', 'C'] } }))
  await settings.saveWarningDetection(ORG, { ...opened, excludedUserIdsFromUnbookedWarnings: ['B', 'D'] }, 'u-actor', opened)
  assert.equal(saved().warningDetection.detectClashes, false)
  assert.deepEqual(saved().warningDetection.excludedUserIdsFromUnbookedWarnings, ['B', 'C', 'D'])
})

test('44: material cut-off, annual leave and My Schedule places keep what a colleague changed', async () => {
  const opened = company({ settings: { materialCutOff: { materialOrderCutOff: true, materialCutOffHour: 16, materialCutOffMinute: 0 }, myScheduleOptions: { customItems: ['Yard'] } }, annualLeaveDefaults: { daysPerYear: 28, startMonth: 1, endMonth: 12, carriesOver: false } })
  colleague((data) => ({ settings: { ...(data.settings as Data), materialCutOff: { materialOrderCutOff: true, materialCutOffHour: 12, materialCutOffMinute: 30 } } }))
  await settings.saveMaterialCutOffSettings(ORG, { ...opened.materialCutOff, materialCutOffOnSaturday: true }, 'u-actor', opened.materialCutOff)
  assert.deepEqual([saved().materialCutOff.materialCutOffHour, saved().materialCutOff.materialCutOffOnSaturday], [12, true])

  colleague(() => ({ bankHolidayRegionId: 'GB-SCT', annualLeaveDefaults: { daysPerYear: 28, startMonth: 4, endMonth: 3, carriesOver: false } }))
  await settings.saveAnnualLeaveSettings(ORG, { ...opened.annualLeaveDefaults, daysPerYear: 30 }, 'GB-ENG-WLS', 'u-actor', { defaults: opened.annualLeaveDefaults, bankHolidayRegionId: 'GB-ENG-WLS' })
  assert.deepEqual([saved().annualLeaveDefaults.daysPerYear, saved().annualLeaveDefaults.startMonth, saved().bankHolidayRegionId], [30, 4, 'GB-SCT'])

  colleague((data) => ({ settings: { ...(data.settings as Data), myScheduleOptions: { showOffice: false, customItems: ['Yard', 'Depot'], customItemEnabled: { Yard: true, Depot: true } } } }))
  await settings.saveMyScheduleOptions(ORG, { ...opened.myScheduleOptions, customItems: ['Yard', 'Workshop'] }, 'u-actor', opened.myScheduleOptions)
  assert.deepEqual([saved().myScheduleOptions.customItems, saved().myScheduleOptions.showOffice], [['Yard', 'Depot', 'Workshop'], false])
})

test('44: company details: only the abbreviation was changed here; the address a colleague saved stays', async () => {
  company()
  const details = { name: 'Acme', hasOfficeAddress: true, officeAddressLine1: '1 High St', officeAddressLine2: '', officeCity: 'Leeds', officeCounty: '', officePostcode: 'LS1 1AA', countryCode: 'GB', documentAbbreviation: '', bankHolidayRegionId: 'GB-ENG-WLS' }
  colleague(() => ({ officeAddressLine1: '9 New Rd', currencyCode: 'EUR' }))
  await settings.saveCompanyDetails(ORG, { ...details, documentAbbreviation: 'ACM', defaultLatitude: 1, defaultLongitude: 2 }, 'GBP', 'u-actor', { details, currencyCode: 'GBP' })
  const now = stored()
  assert.deepEqual([now.officeAddressLine1, now.currencyCode, now.documentAbbreviation, now.defaultLatitude], ['9 New Rd', 'EUR', 'ACM', undefined])
})

// MARK: - 60: the email points to an account that is gone

const { loadInviteClaimState } = loadWithFakeFirestore<typeof import('../orgSetup/inviteUserCore.ts')>('../orgSetup/inviteUserCore.ts')
const CLAIM = `organizations/${ORG}/userEmails/ann@example.com`

test('60: an account that is gone does not stop the invite; no connection still does', async () => {
  store.set(CLAIM, { userId: 'U-GONE' })
  hidden.add('users/U-GONE')
  const claim = await loadInviteClaimState(ORG, 'ann@example.com')
  assert.deepEqual(claim, { existingUsers: [], emailPointer: { exists: true, pointedUserId: 'U-GONE', pointedUser: null } })
  assert.deepEqual(resolveInviteEmailClaim({ inviteEmail: 'ann@example.com', ...claim }), { action: 'allow', reuseUserId: 'U-GONE' })

  hidden.clear()
  unreadable.add('users/U-GONE')
  await assert.rejects(loadInviteClaimState(ORG, 'ann@example.com'), /no connection/)
})

// MARK: - 63: "Resend sign-up email" when no invitation is open

const emails: Data[] = []
globalThis.fetch = (async (_url: unknown, request: { body: string }) => {
  emails.push(JSON.parse(request.body))
  return new Response('{}')
}) as unknown as typeof fetch
const { resendInvitationEmail } = loadWithFakeFirestore<typeof import('../orgSetup/resendInvitation.ts')>('../orgSetup/resendInvitation.ts')
const ANN = { email: 'ann@example.com', organizationId: ORG, firstName: 'Ann', surname: 'Ash', role: 'operative', passwordSet: false, permissions: { operativeMode: true }, hourlyRate: 21, payBasis: 'hourly' }
const invitations = () => [...store].filter(([path]) => path.startsWith('invitations/'))
const resend = (actor: Data = { id: 'u-actor', role: 'admin', permissions: { adminAccess: true } }) =>
  resendInvitationEmail({ organizationId: ORG, organizationName: 'Acme', person: { id: 'P-ANN', email: 'Ann@example.com', firstName: 'Ann' }, actor: actor as never, roster: [] })
function pendingAnn() {
  emails.length = 0
  store.set(`organizations/${ORG}`, { members: {} })
  store.set('users/P-ANN', ANN)
}

test('63: a new invitation only when none is open, and the next press sends that one again', async () => {
  pendingAnn()
  await resend()
  assert.equal(invitations().length, 1)
  const [path, made] = invitations()[0]
  assert.deepEqual([made.email, made.role, made.hourlyRate, made.isUsed], [ANN.email, 'operative', 21, false])
  await resend()
  assert.equal(invitations().length, 1)
  assert.deepEqual(emails.map((sent) => sent.invitationId), [path.split('/')[1], path.split('/')[1]])
  assert.deepEqual(store.get('users/P-ANN'), ANN)
})

test('63: nobody who joined gets one, also with another company\'s account; a manager does not guess', async () => {
  pendingAnn()
  store.set(`organizations/${ORG}`, { members: { 'U-ELSE': 'operative' } })
  store.set('users/U-ELSE', { email: 'Ann@example.com', organizationId: 'ORG-2', passwordSet: true })
  await assert.rejects(resend(), new RegExp(RESEND_INVITATION_REFUSALS.joined))

  pendingAnn()
  await assert.rejects(resend({ id: 'u-actor', role: 'manager', permissions: { manager: true, operatives: true } }), new RegExp(RESEND_INVITATION_REFUSALS.mayBeOpen))

  // An account of the company the rules do not show: it may be hers, so none is made. A member whose account is gone is nobody.
  pendingAnn()
  store.set(`organizations/${ORG}`, { members: { 'U-ELSE': 'operative' } })
  hidden.add('users/U-ELSE')
  await assert.rejects(resend(), new RegExp(RESEND_INVITATION_REFUSALS.unread))
  // Her invitation was used after she was added: she joined, whatever could be read.
  const used = (usedAt?: string) =>
    store.set('invitations/I-USED', { email: ANN.email, organizationId: ORG, role: 'operative', isUsed: true, invitedBy: 'u-actor', ...(usedAt ? { usedAt: at(usedAt) } : {}) })
  store.set('users/P-ANN', { ...ANN, createdAt: at('2027-01-04T09:00:00Z') })
  used('2027-01-04T10:00:00Z')
  await assert.rejects(resend(), new RegExp(RESEND_INVITATION_REFUSALS.joined))
  // When it was used is not known, or when she was added: the sentence of today.
  store.delete('users/U-ELSE')
  hidden.clear()
  used()
  await assert.rejects(resend(), new RegExp(RESEND_INVITATION_REFUSALS.unread))
  used('2027-01-03T10:00:00Z')
  store.set('users/P-ANN', ANN)
  await assert.rejects(resend(), new RegExp(RESEND_INVITATION_REFUSALS.unread))
  assert.deepEqual([emails.length, invitations().length], [0, 1])
  // Used before she was removed and added again: she has not joined, so she gets a new one.
  store.set('users/P-ANN', { ...ANN, createdAt: at('2027-01-04T09:00:00Z') })
  await resend()
  assert.deepEqual([emails.length, invitations().length], [1, 2])
  pendingAnn()
  for (const [path] of invitations()) store.delete(path)
  await resend()
  assert.equal(emails.length, 1)

  pendingAnn()
  for (const [path] of invitations()) store.delete(path)
  trouble.lostAnswers = 1
  await resend()
  assert.equal(emails.length, 1)
  assert.equal(invitations().length, 1)
})

// MARK: - 61: several people booked together

const { bookingGroups } = loadWithFakeFirestore<typeof import('../bookings/bookingGroup.ts')>('../bookings/bookingGroup.ts')

test('61: people booked together share one group, also the ones saved on a second press; one person has none', () => {
  const groups = bookingGroups()
  assert.equal(groups.groupFor('JOB', ['OP-1'], ['OP-1']), undefined)
  const group = groups.groupFor('JOB', ['OP-1', 'OP-2'], ['OP-1', 'OP-2'])
  assert.match(String(group), /^[0-9A-F-]{36}$/)
  groups.saved('OP-1')
  assert.equal(groups.groupFor('JOB', ['OP-2', 'OP-1'], ['OP-2']), group)
  // Other people chosen after a part save: they are not booked together with OP-1.
  const other = groups.groupFor('JOB', ['OP-3', 'OP-4'], ['OP-3', 'OP-4'])
  assert.ok(other && other !== group)
  assert.equal(groups.groupFor('JOB', ['OP-3', 'OP-4'], ['OP-4']), undefined)
  groups.done()
  assert.notEqual(groups.groupFor('JOB', ['OP-1', 'OP-2'], ['OP-1', 'OP-2']), group)
  for (const page of ['components/projects/scheduling/ScheduleOperativeForm.tsx', 'components/book-labour/BookLabourFlowScreen.tsx'])
    assert.match(readFileSync(page, 'utf8'), /createBooking\(\{[\s\S]{0,900}bookingGroupId,/, page)
})
