/**
 * Rulebook 1.201.0 §8: taking back a change of employment type before it counts never retypes a past day. Before, Sam (PAYE
 * throughout) read as self-employed on 1 to 19 December once a planned change was taken back on the 20th.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyEmploymentTypeChange, employmentTypeOnDay, timesheetDaysForPerson } from '.'
import { EMPLOYMENT_CHANGES, employmentChangeBackCases } from './employmentChangeBack.samples'

const LONDON = 'Europe/London'
const run = (name: string) => applyEmploymentTypeChange(EMPLOYMENT_CHANGES[name] as never)
const december = { startDayKey: '2026-12-01', endDayKey: '2026-12-31' }

test('a planned change taken back leaves no change behind, and no past day changes', () => {
  for (const name of [
    'a planned change taken back today',
    'taken back with a date before the planned one',
    'taken back with the planned date itself',
    'taken back with a day after the planned one',
    'a change of today corrected the same day',
    'a change of today corrected with Tomorrow',
    'words written differently',
    'today in New York, already stored in UTC',
  ]) {
    const saved = run(name)
    assert.deepEqual(saved, { employmentType: 'paye', employmentTypeTransitionFrom: null, employmentTypeEffectiveAt: null }, name)
    assert.deepEqual(timesheetDaysForPerson({ email: 'sam@site.test', name: 'Sam', ...saved }, december, LONDON), [], `${name}: no timesheet`)
  }
  const other = run('the other way round')
  assert.deepEqual(other, { employmentType: 'self_employed', employmentTypeTransitionFrom: null, employmentTypeEffectiveAt: null })
  assert.equal(timesheetDaysForPerson({ email: 'sam@site.test', name: 'Sam', ...other }, december, LONDON).length, 31)
})

test('a change that has counted for a day or more, and a first change, are stored as before', () => {
  const yesterday = run('a change of yesterday')
  assert.equal(yesterday.employmentTypeTransitionFrom, 'self_employed')
  assert.equal(yesterday.employmentTypeEffectiveAt?.toISOString(), '2026-12-20T00:00:00.000Z')
  assert.equal(employmentTypeOnDay(yesterday, new Date('2026-12-19T12:00:00Z'), LONDON), 'self_employed')
  const first = run('no change stored')
  assert.equal(first.employmentTypeTransitionFrom, 'self_employed')
  const same = run('the same type saved again keeps the planned change')
  assert.equal(same.employmentType, 'self_employed')
  assert.equal(same.employmentTypeEffectiveAt?.toISOString(), '2027-01-05T00:00:00.000Z')
})

test('the contract has every case', () => {
  assert.equal(employmentChangeBackCases().length, Object.keys(EMPLOYMENT_CHANGES).length)
})
