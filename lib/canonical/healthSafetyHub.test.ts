import assert from 'node:assert/strict'
import test from 'node:test'
import { healthSafetyHubStats } from './healthSafetyHub'
import { toolboxIssueIsScheduled, toolboxTalkAwaitingCount } from './toolboxTalkSigning'

const now = Date.UTC(2026, 11, 23, 12)
const issues = [
  { id: 'i1', publishAtMs: null, issuedAtMs: 10 },
  { id: 'i2', publishAtMs: now + 1, issuedAtMs: 30 },
  { id: 'i3', publishAtMs: now, issuedAtMs: 20 },
]
const signatures = [
  { id: 's1', issueId: 'i1', userId: 'ME', status: 'signed' },
  { id: 's2', issueId: 'i1', userId: 'b', status: 'pending' },
  { id: 's3', issueId: 'i2', userId: 'me', status: 'pending' },
  { id: 's4', issueId: 'i3', userId: 'old-me', status: 'pending' },
  { id: 's5', issueId: 'gone', userId: 'me', status: 'pending' },
]

test('hub figures leave out scheduled talks and signatures of talks that are gone', () => {
  assert.deepEqual(healthSafetyHubStats({ issues, signatures, ramsDocuments: [1, 2], nowMs: now }), {
    talksIssued: 2,
    scheduledTalks: 1,
    ramsDocuments: 2,
    signatureCount: 3,
    signedCount: 1,
    awaitingSignatures: 2,
  })
  assert.equal(healthSafetyHubStats({ issues: [{ id: 'i1' }], signatures: null, nowMs: now }).talksIssued, 1)
})

test('the figures are the toolbox talk rules: the same scheduled test, the same people waited for', () => {
  const roster = [{ id: 'me', formerUserIds: ['OLD-ME'] }, { id: 'b' }]
  const rows = [...signatures, { id: 's6', issueId: 'I3', userId: 'ME', status: 'signed' }]
  const stats = healthSafetyHubStats({ issues, signatures: rows, nowMs: now, roster })
  // s4 (old-me on i3) is the person who signed i3 as "ME": still a row, no longer waited for.
  assert.equal(stats.awaitingSignatures, 1)
  assert.equal(stats.awaitingSignatures, toolboxTalkAwaitingCount({ issues, signatures: rows, nowMs: now, roster }))
  assert.equal(stats.scheduledTalks, issues.filter((issue) => toolboxIssueIsScheduled(issue, now)).length)
  assert.deepEqual([stats.signedCount, stats.signatureCount], [2, 4])
})

test('junk: no lists, a publish time that is not a number', () => {
  const none = healthSafetyHubStats({ issues: null, signatures: undefined, ramsDocuments: null, nowMs: now })
  assert.deepEqual(Object.values(none), [0, 0, 0, 0, 0, 0])
  const odd = [{ id: 'x', publishAtMs: Number.NaN }, { id: 'y', publishAtMs: String(now + 1) as never }]
  assert.equal(healthSafetyHubStats({ issues: odd, signatures: [], nowMs: now }).talksIssued, 2)
})
