import assert from 'node:assert/strict'
import test from 'node:test'
import { buildLeaveDecisionPeerNotifications } from '../annualLeave/notifyHolidayRequestDecision'
import { syntheticUuidFromKey } from '../ios-parity/uuid'
import { useOrganizationDocumentStore } from '../stores/organizationDocumentStore'
import { rulebookPerson, rulebookRoster } from '../staff/rulebookPeople'
import { UserRole, type HolidayBooking, type User } from '../../types'
import {
  holidayCancellationRequested,
  leaveDecisionPeerNotices,
  lineManagerPeerRecipients,
  notificationDeliversDevicePush,
  organizationTimeZone,
  personSignatureName,
} from './index'

// P664: what a leave decision writes for the person's other line managers (web `buildLeaveDecisionPeerNotifications`,
// iOS `NotificationService.notifyLineManagerPeerAction` with `AnnualLeaveNoticeText.decisionDateText`).

const user = (id: string, firstName: string, surname: string, over: Partial<User> = {}): User =>
  ({
    id,
    email: `${id}@x.test`,
    firstName,
    surname,
    organizationId: 'org-1',
    role: UserRole.MANAGER,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    permissions: { manager: true, operativeMode: false, adminAccess: false },
    ...over,
  }) as unknown as User

const jo = user('u-jo', 'Jo', 'Smith', {
  role: UserRole.OPERATIVE,
  permissions: { manager: false, operativeMode: true, adminAccess: false } as User['permissions'],
  assignedManagerUserIds: ['m-pat', 'm-kim', 'm-raj', 'm-gone'],
})
const roster = [jo, user('m-pat', 'Pat', 'Lee'), user('m-kim', 'Kim', 'Fox'), user('m-raj', '', ''), user('m-gone', 'Al', 'Gone', { isActive: false })]

const booking = (over: Partial<HolidayBooking> = {}): HolidayBooking =>
  ({
    id: '3F2504E0-4F89-41D3-9A0C-0305E82C3301',
    organizationId: 'org-1',
    userId: 'u-jo',
    startDate: new Date('2026-12-08T00:00:00Z'),
    endDate: new Date('2026-12-08T00:00:00Z'),
    status: 'pending',
    timeSlot: 'FULL DAY',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...over,
  }) as HolidayBooking

/** Web's own code before this rule (`Intl` dates, the key and the words in place). */
function before(input: { booking: HolidayBooking; approved: boolean; decidedByName: string; decidedByUserId: string; users: User[] }, timeZone: string) {
  const day = (date: Date) => new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(date)
  const key = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  const requester = input.users.find((row) => row.id === input.booking.userId)
  if (!requester) return []
  const decider = input.users.find((row) => row.id === input.decidedByUserId)
  const peers = lineManagerPeerRecipients(rulebookPerson(requester, input.users), decider ? rulebookPerson(decider, input.users) : input.decidedByUserId || null, rulebookRoster(input.users))
  const { startDate, endDate, timeSlot } = input.booking
  const dates = key(startDate) === key(endDate) ? `${day(startDate)} (${timeSlot})` : `${day(startDate)} – ${day(endDate)} (${timeSlot})`
  const actorName = input.decidedByName.trim() || 'Manager'
  const verb = input.approved ? 'approved' : 'declined'
  const subject = holidayCancellationRequested(input.booking) ? 'annual leave cancellation' : 'annual leave request'
  return peers.map((peerId) => ({
    dedupeKey: `lmPeer|${actorName}|${dates}|${peerId}|${verb}`,
    type: 'line_manager_peer_update',
    title: 'Line manager update',
    message: `${actorName} ${verb} ${personSignatureName(requester).trim()}'s ${subject}. ${dates}`,
    userId: peerId,
    relatedId: input.booking.id,
  }))
}

test('P664: web writes the same rows under the same ids as before, in every month, length, zone and decision', async (t) => {
  const stored = useOrganizationDocumentStore.getState()
  t.after(() => useOrganizationDocumentStore.setState(stored))
  let compared = 0
  for (const countryCode of ['GB', 'AU', 'US', 'AE']) {
    useOrganizationDocumentStore.setState({ data: { countryCode } } as never)
    const timeZone = organizationTimeZone(countryCode)
    for (let month = 0; month < 12; month += 1) {
      // 23:30 and midnight UTC: another day in most zones.
      for (const start of [Date.UTC(2026, month, 7, 23, 30), Date.UTC(2026, month, 28)]) {
        for (const days of [0, 1, 6]) {
          for (const timeSlot of ['FULL DAY', 'AM', 'PM'] as const) {
            for (const [approved, over] of [[true, {}], [false, { decisionNote: 'Too many off' }], [true, { cancellationRequestedAt: new Date(1) }], [false, { cancellationRequestedByUserId: 'u-jo' }]] as const) {
              const input = {
                organizationId: 'org-1',
                booking: booking({ startDate: new Date(start), endDate: new Date(start + days * 86_400_000), timeSlot, ...over }),
                approved,
                decidedByName: month % 2 ? 'Pat Lee' : ' ',
                decidedByUserId: 'm-pat',
                users: roster,
              }
              const cancelling = holidayCancellationRequested(input.booking)
              const kind = approved ? (cancelling ? 'cancellationApproved' : 'approved') : cancelling ? 'cancellationDeclined' : 'declined'
              const old = before(input, timeZone)
              assert.equal(old.length, 2)
              const expected = await Promise.all(old.map(async ({ dedupeKey, ...row }) => ({
                  // 1.178.0: the decision and the holiday are part of the id; everything else is as before. 1.188.0: also the
                  // second the cancellation was asked, when the record holds it, so each request has its own notice.
                  id: await syntheticUuidFromKey(`${dedupeKey}|${kind}|${String(row.relatedId).toLowerCase()}${'cancellationRequestedAt' in over ? '|req0' : ''}`),
                  ...row,
                })))
              assert.deepEqual(buildLeaveDecisionPeerNotifications(input), expected)
              compared += 1
            }
          }
        }
      }
    }
  }
  assert.equal(compared, 4 * 12 * 2 * 3 * 3 * 4)
})

const rows = (over: Record<string, unknown> = {}) =>
  leaveDecisionPeerNotices({
    kind: 'approved',
    holidayId: 'H1',
    subject: { id: 'u-jo' },
    subjectName: 'Jo Smith',
    decider: 'm-pat',
    decidedByName: 'Pat Lee',
    startDayKey: '2026-09-08',
    endDayKey: '2026-09-08',
    timeSlot: 'FULL DAY',
    roster: rulebookRoster(roster),
    ...over,
  } as Parameters<typeof leaveDecisionPeerNotices>[0])

test('P664: the other active line managers, never the decider or the person; no push', async () => {
  const [kim, raj, ...rest] = rows()
  assert.deepEqual([kim.userId, raj.userId, rest.length], ['m-kim', 'm-raj', 0])
  assert.equal(kim.message, "Pat Lee approved Jo Smith's annual leave request. 8 Sept 2026 (FULL DAY)")
  assert.equal(kim.id, await syntheticUuidFromKey('lmPeer|Pat Lee|8 Sept 2026 (FULL DAY)|m-kim|approved|approved|h1'))
  assert.equal(notificationDeliversDevicePush(kim.type), false)
})

test('P664: the four decisions, a range, half a day, and no decider name', () => {
  const words = (over: Record<string, unknown>) => rows(over)[0]?.message
  assert.equal(words({ kind: 'declined', reason: 'Too busy' }), "Pat Lee declined Jo Smith's annual leave request. 8 Sept 2026 (FULL DAY)")
  assert.equal(words({ kind: 'cancellationApproved', timeSlot: 'AM' }), "Pat Lee approved Jo Smith's annual leave cancellation. 8 Sept 2026 (AM)")
  assert.equal(words({ kind: 'cancellationDeclined', endDayKey: '2026-10-02' }), "Pat Lee declined Jo Smith's annual leave cancellation. 8 Sept 2026 – 2 Oct 2026 (FULL DAY)")
  assert.equal(words({ decidedByName: null }), "Manager approved Jo Smith's annual leave request. 8 Sept 2026 (FULL DAY)")
})

test('P664: nothing without a holiday id, a day, a person or a known decision', () => {
  for (const over of [{ holidayId: ' ' }, { startDayKey: '' }, { subject: null }, { kind: 'removed' }, { roster: [] }]) assert.deepEqual(rows(over), [])
})

test('1.178.0: every decision is its own row: two people on the same dates, a request and then its cancellation, a rebooked day', () => {
  const id = (over: Record<string, unknown>) => rows(over)[0]?.id
  const first = id({})
  const others = [
    id({ holidayId: 'H2', subject: { id: 'u-sam' }, subjectName: 'Sam Lee', roster: rulebookRoster(roster.map((row) => ({ ...row, id: row.id === 'u-jo' ? 'u-sam' : row.id }))) }),
    id({ kind: 'cancellationApproved' }),
    id({ holidayId: 'H3' }),
  ]
  assert.ok(others.every(Boolean))
  assert.equal(new Set([first, ...others]).size, 4)
  // The same decision again (a retry), and the id in another letter case, stay one row.
  assert.equal(id({}), first)
  assert.equal(id({ holidayId: 'h1' }), first)
})
