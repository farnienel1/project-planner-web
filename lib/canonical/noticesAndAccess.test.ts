import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index'
import {
  CANCELLATION,
  CANCELLATION_ASKED,
  CANCELLATION_PEERS,
  FIRST_ASK,
  NOTICE_ROSTER,
  SECOND_ASK,
  noticesAndAccessCases,
} from './noticesAndAccess.samples'

test('point 80: each request to cancel leave, and each answer to it, is told once', () => {
  const rows = (cancellationRequestedAtMs?: number) => [
    R.holidayRequestNotice({ ...CANCELLATION_ASKED, cancellationRequestedAtMs })?.id,
    R.holidayDecisionNotice({ ...CANCELLATION, cancellationRequestedAtMs })?.id,
    ...R.leaveDecisionPeerNotices({ ...CANCELLATION_PEERS, cancellationRequestedAtMs }).map((row) => row.id),
  ]
  const first = rows(FIRST_ASK)
  assert.equal(first.length, 3, 'the approver, Sam, and the other line manager')
  assert.equal(new Set([...first, ...rows(SECOND_ASK), ...rows()]).size, 9)
  assert.deepEqual(rows(FIRST_ASK + 999), first, 'the same request, whatever part of the second an app keeps')
  // With no time it is the row every app wrote before, and leave that is not a cancellation never reads the time.
  assert.equal(R.holidayDecisionNotice(CANCELLATION)?.id, R.notificationDocumentId('holidayDecision|H-1|U-SAM|false|cancellation'))
  const asked = { ...CANCELLATION_ASKED, cancellation: false }
  assert.deepEqual(R.holidayRequestNotice({ ...asked, cancellationRequestedAtMs: FIRST_ASK }), R.holidayRequestNotice(asked))
  const approved = { ...CANCELLATION, kind: 'approved' as const }
  assert.deepEqual(R.holidayDecisionNotice({ ...approved, cancellationRequestedAtMs: FIRST_ASK }), R.holidayDecisionNotice(approved))
})

test("point 78: a job's manager stored under an old id is told about a variation, once", () => {
  assert.deepEqual(R.jobManagerUserIds({ managerIds: ['INVITE-PAT', 'u-pat'] }, [], NOTICE_ROSTER), ['U-PAT'])
  assert.deepEqual(R.jobManagerUserIds({ managerIds: ['invite-pat'] }, [], [{ ...NOTICE_ROSTER[1], isActive: false }]), [])
  const told = (jobManagerUserIds: string[], actorUserId: string | null = null) => R.variationNoticeRecipients({ roster: NOTICE_ROSTER, jobManagerUserIds, actorUserId })
  assert.deepEqual(told(['invite-pat', 'U-PAT']), ['U-ADMIN', 'U-PAT'])
  assert.deepEqual(told(['u-ann']), ['U-ADMIN', 'U-ANN'])
  assert.deepEqual(told(['invite-pat'], 'U-PAT'), ['U-ADMIN'], 'never about their own')
  assert.deepEqual(told(['U-SAM']), ['U-ADMIN'], 'an operative never is')
})

test('the contract samples are plain JSON', () => {
  for (const sample of noticesAndAccessCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
})
