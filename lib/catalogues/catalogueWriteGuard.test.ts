import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobTypesRecoveredFromJobs } from '../canonical/index.ts'
import { refuseEmptyOverwrite } from './catalogueWriteGuard.ts'

test('refuseEmptyOverwrite keeps existing catalogue data', () => {
  assert.throws(() => refuseEmptyOverwrite(['CAT A'], [], 'job types'), /empty list/)
  assert.deepEqual(refuseEmptyOverwrite(['CAT A'], ['CAT B'], 'job types'), ['CAT B'])
})

test('names still used on live records come back once each (now rulebook jobTypesRecoveredFromJobs)', () => {
  const named = (name: string) => ({ id: name, data: { customJobType: name } })
  assert.deepEqual(jobTypesRecoveredFromJobs([named('CAT A'), named('  CAT A  '), named('Small Works')]), ['CAT A', 'Small Works'])
})
