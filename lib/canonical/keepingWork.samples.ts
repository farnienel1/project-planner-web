/** Cross-platform contract cases for the owner's list of 26 December: work that would get lost or overwritten. */
import { bookingGroupIdForSave, deadlineFormKept, leaveDecisionState, sensitiveProfileChangeFields, settingsWithMyChanges, timesheetNotSavedMessage, timesheetRowsSaved } from '.'
import { evidenceOf, work } from './timesheetEntryRows.samples'
import { keptChangeDecision, waitingChangesKeptText, waitingChangesPlan } from './keptChanges'
import { offlineBookingRefusedReason, offlineSyncResultRows } from './offlineSyncResults'
import { newInvitationMessage, resendInvitationPlan } from './resendInvitation'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }
type Call = [name: string, input: unknown]

const pending = { userId: 'OP', status: 'pending' }
const cancelAsked = { userId: 'OP', status: 'approved', approvedByUserId: 'M1', cancellationRequestedByUserId: 'OP' }
const leaveDecisions: Call[] = [
  ['still waiting', { action: 'approve', approverUid: 'M2', stored: pending }],
  ['another manager approved it first', { action: 'decline', approverUid: 'M2', stored: { ...pending, status: 'approved', approvedByUserId: 'M1' } }],
  ['the same answer by another manager', { action: 'approve', approverUid: 'M2', stored: { ...pending, status: 'approved', approvedByUserId: 'M1' } }],
  ['their own approval, whose answer was lost', { action: 'approve', approverUid: 'M2', stored: { ...pending, status: 'approved', approvedByUserId: 'M2' }, sentBefore: true }],
  ['their own approval, then a cancellation asked', { action: 'approve', approverUid: 'M1', stored: cancelAsked }],
  ['the person changed the days meanwhile', { action: 'approve', approverUid: 'M2', stored: { ...pending, startDayKey: '2026-12-07', endDayKey: '2026-12-11', timeSlot: 'FULL DAY' }, seen: { startDayKey: '2026-12-07', endDayKey: '2026-12-08', timeSlot: 'FULL DAY' } }],
  ['the days on the screen', { action: 'approve', approverUid: 'M2', stored: { ...pending, startDayKey: '2026-12-07', endDayKey: '2026-12-08', timeSlot: 'FULL DAY' }, seen: { startDayKey: '2026-12-07', endDayKey: '2026-12-08', timeSlot: 'Full day' } }],
  ['withdrawn', { action: 'approve', approverUid: 'M2', stored: null }],
  ['a cancellation still waiting', { action: 'approveCancellation', approverUid: 'M2', stored: cancelAsked }],
  ['a cancellation accepted by somebody else', { action: 'approveCancellation', approverUid: 'M2', stored: null }],
  ['their own accepted cancellation, whose answer was lost', { action: 'approveCancellation', approverUid: 'M2', stored: null, sentBefore: true }],
  ['a cancellation refused by somebody else', { action: 'approveCancellation', approverUid: 'M2', stored: { userId: 'OP', status: 'approved' } }],
  ['keep the booking, whose answer was lost', { action: 'keepBooking', approverUid: 'M2', stored: { userId: 'OP', status: 'approved' }, sentBefore: true }],
]

const deadline = { assigneeUserIds: ['U-SAM', 'u-kim'], assignees: ['Sam Lee', 'Kim Ash'], siteAuditId: 'A-9', siteAuditTitle: 'Weekly audit' }
const deadlineForms: Call[] = [
  ['somebody deactivated and an audit that cannot be found', { item: deadline, people: [{ id: 'u-sam' }], audits: [{ id: 'A-1' }] }],
  ['everybody and the audit are offered', { item: deadline, people: [{ id: 'u-sam' }, { id: 'u-kim' }], audits: [{ id: 'a-9' }] }],
  ['no stored name, no title', { item: { assigneeUserIds: ['u-kim'], assignees: [], siteAuditId: 'A-9' }, people: [], audits: [] }],
  ['a new deadline', { item: null, people: [], audits: [] }],
]

const declined = { managerDecision: 'declined', managerRevisedAmount: 0 }
const both = [...evidenceOf('P1'), ...evidenceOf('new')]
const rows = (over: Record<string, unknown>) => ({ kind: 'priceWork', loaded: [work('P1', 40)], decisions: false, ...over })
const notSavedRows: Call[] = [
  ['everything was kept', rows({ next: [work('P1', 45), work('P2', 5)], after: [work('P1', 45), work('P2', 5), work('P3', 9)] })],
  ['a new line and a new photo that are not there', rows({ next: [work('P1', 40, { evidence: both }), work('P2', 5)], after: [work('P1', 40)] })],
  ['a change that is not there', rows({ next: [work('P1', 45)], after: [work('P1', 60)] })],
  ['declined here, deleted there', rows({ next: [work('P1', 40, declined)], after: [], decisions: true })],
  ['approved at 40, changed to 60 there', rows({ loaded: [work('P1', 40, { managerDecision: 'pending' })], next: [work('P1', 40, { managerDecision: 'approved' })], after: [work('P1', 60, { managerDecision: 'approved' })], decisions: true })],
  ['a decision on an owner’s save is not theirs', rows({ next: [work('P1', 40, declined)], after: [work('P1', 40)] })],
]
const notSavedWords: Call[] = [
  ['nothing', []],
  ['a photo, a line and a decision', [{ kind: 'priceWork', title: 'Risers', what: 'photo', photo: 'riser.jpg' }, { kind: 'expense', title: '', what: 'line' }, { kind: 'priceWork', title: 'Risers', what: 'decision' }]],
]

const tax = (over: Record<string, unknown>) => ({ privateDoc: { utrNumber: '1234567890', vatNumber: 'GB1' }, legacyUser: null, updatedByUserId: 'ADMIN', ...over })
const taxChanges: Call[] = [
  ['only the VAT number was typed: the UTR stays as stored', tax({ changed: { vatNumber: 'GB2' } })],
  ['the UTR was taken off', tax({ changed: { utrNumber: '', vatNumber: null } })],
  ['nothing private yet: the number still on the user document stays', tax({ privateDoc: null, legacyUser: { utrNumber: '55' }, changed: { vatNumber: 'GB2' } })],
  ['too long', tax({ changed: { vatNumber: '123456789012345678901' } })],
]

const opened = { note: '', dates: ['5', '20'], out: ['A', 'B'], start: { hour: 8, minute: 0 } }
const settingsPages: Call[] = [
  ['different fields: both', { opened, stored: { ...opened, dates: ['7', '20'], start: { hour: 7, minute: 0 } }, draft: { ...opened, note: 'Hi', start: { hour: 8, minute: 30 } } }],
  ['a list with places: place by place', { opened, stored: { ...opened, dates: ['7', '20'] }, draft: { ...opened, dates: ['5', '21'] } }],
  ['a list of people: each side’s added and taken off', { opened, stored: { ...opened, out: ['A', 'B', 'C'] }, draft: { ...opened, out: ['B', 'D'] }, sets: ['out'] }],
  ['the same field on both: this page’s', { opened, stored: { ...opened, note: 'There' }, draft: { ...opened, note: 'Here' } }],
  ['what the page showed is not known: the page', { opened: null, stored: opened, draft: { ...opened, note: 'Here' } }],
]

const pendingAnn = { id: 'P-ANN', data: { email: 'ann@example.com', firstName: 'Ann', surname: 'Ash', role: 'operative', passwordSet: false, employmentType: 'paye', permissions: { operativeMode: true, isSuperAdmin: true }, assignedManagerUserIds: ['M1'], payBasis: 'day', dayRate: 180, tradeTypePreset: 'Electrician' } }
const resend = (over: Record<string, unknown>) => ({ invitations: [], seesAll: true, everythingRead: true, person: pendingAnn, accounts: [pendingAnn], organizationId: 'ORG-1', invitedBy: 'ADMIN', createdAt: 1700000000000, ...over })
const usedInvitation = (usedAt: number | null) =>
  resend({ person: { ...pendingAnn, data: { ...pendingAnn.data, createdAt: 1700000000000 } }, invitations: [{ id: 'I-USED', data: { isUsed: true, usedAt, role: 'operative' } }] })
const resends: Call[] = [
  ['an open invitation goes out again', resend({ invitations: [{ id: 'I-1', data: { role: 'operative', firstName: 'Ann', createdAt: 5 } }], seesAll: false })],
  ['none open: a new one with everything on the pending person', resend({})],
  ['a manager with none of their own: somebody else’s may be open', resend({ seesAll: false })],
  ['signed up here', resend({ person: null, accounts: [{ id: 'U-ANN', data: { ...pendingAnn.data, passwordSet: true } }] })],
  ['joined with an account from another company', resend({ accounts: [pendingAnn, { id: 'U-ELSE', data: { email: 'ann@example.com', organizationId: 'ORG-2', passwordSet: true } }] })],
  ['an invitation used after this row was made: they signed up', usedInvitation(1700000500000)],
  ['removed and added again: the invitation of the first time does not count', usedInvitation(1699999000000)],
  ['a used invitation without a time', usedInvitation(null)],
  ['an account of the company that could not be read', resend({ everythingRead: false })],
  ['deleted in the meantime', resend({ person: null, accounts: [] })],
  ['no user level', resend({ person: { id: 'P-ANN', data: { email: 'ann@example.com', passwordSet: false, permissions: {} } } })],
]
const groups: Call[] = [
  ['three people', { personIds: ['OP-1', 'OP-2', 'OP-3'], newGroupId: 'G-NEW' }],
  ['one person on several days: no group', { personIds: ['OP-1', 'op-1'], newGroupId: 'G-NEW' }],
  ['editing a group that keeps a booking', { personIds: ['OP-1'], newGroupId: 'G-NEW', editingGroupId: 'G-OLD', keptGroupCount: 1 }],
  ['editing a group that keeps none', { personIds: ['OP-1'], newGroupId: 'G-NEW', editingGroupId: 'G-OLD', keptGroupCount: 0 }],
]
const invitationOutcomes: Call[] = ['saved', 'otherSaved', 'notSaved', 'unknown'].map((outcome) => [outcome, outcome])

const DAY = 24 * 60 * 60 * 1000
const NOW = 1800000000000
const waiting = [
  { id: 'ann-here', organizationId: 'ORG-1', userId: 'ANN', keptSinceMs: NOW - 30 * DAY },
  { id: 'ann-too-old', organizationId: 'ORG-1', userId: 'ann', keptSinceMs: NOW - 31 * DAY },
  { id: 'ann-elsewhere', organizationId: 'ORG-2', userId: 'ANN' },
  { id: 'no-account', organizationId: 'org-1' },
  { id: 'ben-here', organizationId: 'ORG-1', userId: 'BEN' },
  { id: 'ben-too-old', organizationId: 'ORG-1', userId: 'BEN', keptSinceMs: NOW - 40 * DAY },
]
const plan = (over: Record<string, unknown>) => ({ moment: 'signedIn', items: waiting, userId: 'ANN', organizationId: 'ORG-1', memberOrganizationIds: null, nowMs: NOW, ...over })
const waitingPlans: Call[] = [
  ['Ann is signed out by the app', plan({ moment: 'signedOutByApp' })],
  ['Ann chose to sign out', plan({ moment: 'signedOutByPerson' })],
  ['Ann is back, her companies not known yet', plan({})],
  ['Ann is back and has left the second company', plan({ memberOrganizationIds: ['ORG-1'] })],
  ['somebody else signs in', plan({ userId: 'CAT' })],
  ['Ann is signed in, no company open', plan({ organizationId: null })],
]
const slot = { workStartTime: '08:00', workEndTime: '17:00' }
const kept: Call[] = [
  ['an edit nobody else touched; another field changed', { before: slot, after: { workEndTime: '15:00' }, live: { ...slot, notes: 'Ring the bell' } }],
  ['somebody changed the same field since', { before: slot, after: { workEndTime: '15:00' }, live: { ...slot, workEndTime: '12:00' } }],
  ['it was saved already', { before: slot, after: { workEndTime: '15:00' }, live: { ...slot, workEndTime: '15:00' } }],
  ['the booking was deleted', { before: slot, after: { workEndTime: '15:00' }, live: null }],
  ['what the phone had is not known', { after: { workEndTime: '15:00' }, live: slot }],
  ['a field that was not stored before', { before: {}, after: { notes: 'Gate 2' }, live: slot }],
  ['a new booking', { before: null, after: slot, live: null }],
  ['a new booking that was saved already', { before: null, after: slot, live: slot }],
  ['a new booking somebody deleted', { before: null, after: slot, live: null, tombstoned: true }],
]
const notSynced: Call[] = [
  ['a change that waited too long, one for a company they left', ['waitedTooLong', 'leftCompany'].map((reason) => ({ id: reason, kind: 'edit', reason, attempted: { dayKey: '2026-11-24', place: 'Station Road', startTime: '07:00', endTime: '16:00' }, atMs: NOW }))],
  ['a new booking the server refused, and one removed elsewhere (1.198.0)', ['permission', 'missing'].map((reason) => ({ id: reason, kind: 'create', reason, organizationId: 'ORG', live: null, attempted: { dayKey: '2026-11-24', place: 'Station Road', startTime: '07:00', endTime: '16:00' }, atMs: NOW }))],
]
const refusedBookings: Call[] = [
  ['the company does not know this person any more', { member: false }],
  ['made and then removed elsewhere', { member: true, tombstoned: true }],
  ['neither could be read', { member: null, tombstoned: null }],
]
const counts: Call[] = [['none', 0], ['one', 1], ['three', 3]]

export function keepingWorkCases(): Case[] {
  const run = (name: string, fn: (input: never) => unknown, calls: Call[]): Case[] =>
    calls.map(([label, input]) => {
      const plain = JSON.parse(JSON.stringify(input))
      return { function: name, name: label, input: plain, expected: JSON.parse(JSON.stringify(fn(plain as never))) }
    })
  return [
    ...run('leaveDecisionState', leaveDecisionState, leaveDecisions),
    ...run('deadlineFormKept', deadlineFormKept, deadlineForms),
    ...run('sensitiveProfileChangeFields', sensitiveProfileChangeFields, taxChanges),
    ...run('bookingGroupIdForSave', bookingGroupIdForSave, groups),
    ...run('waitingChangesPlan', waitingChangesPlan, waitingPlans),
    ...run('waitingChangesKeptText', waitingChangesKeptText, counts),
    ...run('offlineSyncResultRows', offlineSyncResultRows, notSynced),
    ...run('offlineBookingRefusedReason', offlineBookingRefusedReason, refusedBookings),
    ...run('keptChangeDecision', keptChangeDecision, kept),
    ...run('resendInvitationPlan', resendInvitationPlan, resends),
    ...run('newInvitationMessage', newInvitationMessage, invitationOutcomes),
    ...run('settingsWithMyChanges', settingsWithMyChanges, settingsPages),
    ...run('timesheetRowsSaved', timesheetRowsSaved, notSavedRows),
    ...run('timesheetNotSavedMessage', timesheetNotSavedMessage, notSavedWords),
  ]
}
