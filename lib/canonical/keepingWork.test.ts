/** The owner's list of 26 December: what the shared rules answer when work would get lost or overwritten. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { timesheetSavePlan } from '.'
import { keepingWorkCases } from './keepingWork.samples'
import { BOSS, SAM, evidenceOf, page, sheet, work } from './timesheetEntryRows.samples'

const answer = (fn: string, name: string) => keepingWorkCases().find((row) => row.function === fn && row.name === name)?.expected

test('34: the first decision on a leave request stands, and a person\'s own lost answer is never "somebody else"', () => {
  const said = Object.fromEntries(keepingWorkCases().filter((row) => row.function === 'leaveDecisionState').map((row) => [row.name, row.expected]))
  assert.deepEqual(said, {
    'still waiting': 'open',
    'another manager approved it first': 'closed',
    'the same answer by another manager': 'closed',
    'their own approval, whose answer was lost': 'made',
    'their own approval, then a cancellation asked': 'closed',
    'the person changed the days meanwhile': 'closed',
    'the days on the screen': 'open',
    withdrawn: 'closed',
    'a cancellation still waiting': 'open',
    'a cancellation accepted by somebody else': 'closed',
    'their own accepted cancellation, whose answer was lost': 'made',
    'a cancellation refused by somebody else': 'closed',
    'keep the booking, whose answer was lost': 'made',
  })
})

test('41: a timesheet save says which photo, line or decision was not saved, and nothing when all of it was', () => {
  const rows = (name: string) => (answer('timesheetRowsSaved', name) as { notSaved: unknown[] }).notSaved
  assert.deepEqual(rows('everything was kept'), [])
  assert.deepEqual(rows('a new line and a new photo that are not there'), [
    { kind: 'priceWork', title: 'Work P1', what: 'photo', photo: 'new.jpg' },
    { kind: 'priceWork', title: 'Work P2', what: 'line' },
  ])
  assert.deepEqual(rows('a change that is not there'), [{ kind: 'priceWork', title: 'Work P1', what: 'line' }])
  assert.deepEqual(rows('a decision on an owner’s save is not theirs'), [])
  assert.equal(
    answer('timesheetNotSavedMessage', 'a photo, a line and a decision'),
    'Not saved: the photo “riser.jpg” on “Risers”, your change to an expense, your decision on “Risers”. Somebody else changed this timesheet at the same time. Check it, then try again.'
  )
  assert.equal(answer('timesheetNotSavedMessage', 'nothing'), null)

  // Through the whole save: Sam deletes his line, or changes its amount, while his line manager declines it.
  const plan = (input: object) => timesheetSavePlan(JSON.parse(JSON.stringify(input)) as never)
  const loaded = page({ priceWorkEntries: [work('P1', 40)] })
  const next = page({ priceWorkEntries: [work('P1', 40, { managerDecision: 'declined', managerRevisedAmount: 0 })] })
  const said = [{ kind: 'priceWork', title: 'Work P1', what: 'decision' }]
  assert.deepEqual(plan({ ...BOSS, stored: sheet(), loaded, next }).notSaved, said)
  assert.deepEqual(plan({ ...BOSS, stored: sheet({ priceWorkEntries: [work('P1', 60)] }), loaded, next }).notSaved, said)
  assert.equal('notSaved' in plan({ ...BOSS, stored: sheet({ priceWorkEntries: [work('P1', 40)] }), loaded, next }), false)
  // Two devices of Sam's add a photo each: both are kept, so nothing is said.
  const photo = (name: string) => work('P1', 40, { evidence: [...evidenceOf('P1'), ...evidenceOf(name)] })
  assert.equal('notSaved' in plan({ ...SAM, stored: sheet({ priceWorkEntries: [photo('there')] }), loaded, next: page({ priceWorkEntries: [photo('here')] }) }), false)

  // It is said until that same thing is saved: a save of something else, or of nothing, does not take it off.
  const stored = { priceWorkEntries: [work('P1', 40)] }
  const after = (sheetNow: object, notSavedShown: unknown = said) => plan({ ...BOSS, stored: sheet(stored), loaded, next: page({ ...stored, ...sheetNow }), notSavedShown })
  assert.deepEqual([after({ managerNote: 'Gate 2' }).notSaved, after({}).notSaved], [said, said])
  assert.equal('notSaved' in plan({ ...BOSS, stored: sheet(stored), loaded, next, notSavedShown: said }), false)
  // A photo that is added again is a new file with the same name.
  const lost = [{ kind: 'priceWork', title: 'Work P1', what: 'photo', photo: evidenceOf('here')[0].name }]
  const add = (name: string) => plan({ ...SAM, stored: sheet(stored), loaded, next: page({ priceWorkEntries: [photo(name)] }), notSavedShown: lost }).notSaved
  assert.deepEqual([add('here'), add('there')], [undefined, lost])
})

test('46: work waiting at a sign-out by the app is kept for its owner, sent only when they are back, and never over something newer', () => {
  assert.deepEqual(answer('waitingChangesPlan', 'Ann is signed out by the app'), {
    send: [], keep: ['ann-here', 'ann-too-old', 'ann-elsewhere', 'no-account', 'ben-here', 'ben-too-old'], remove: [], notSent: [],
  })
  assert.deepEqual(answer('waitingChangesPlan', 'Ann is back and has left the second company'), {
    send: ['ann-here', 'no-account'], keep: ['ben-here', 'ben-too-old'], remove: [],
    notSent: [{ id: 'ann-too-old', reason: 'waitedTooLong' }, { id: 'ann-elsewhere', reason: 'leftCompany' }],
  })
  // Somebody else on the phone never makes Ann's or Ben's go away, however old: each is told when they are back themselves.
  assert.deepEqual(answer('waitingChangesPlan', 'somebody else signs in'), {
    send: ['no-account'], keep: ['ann-here', 'ann-too-old', 'ann-elsewhere', 'ben-here', 'ben-too-old'], remove: [], notSent: [],
  })
  const rows = answer('offlineSyncResultRows', 'a change that waited too long, one for a company they left') as { title: string; detail: string }[]
  assert.deepEqual(rows.map((row) => row.detail), ['It waited on this phone for more than 30 days', 'You are no longer in that company'])
  assert.equal(answer('waitingChangesKeptText', 'none'), null)
  assert.match(String(answer('waitingChangesKeptText', 'three')), /^3 changes .* within 30 days to send them\.$/)
  assert.equal(answer('keptChangeDecision', 'an edit nobody else touched; another field changed'), 'send')
  assert.equal(answer('keptChangeDecision', 'somebody changed the same field since'), 'refuseChanged')
  assert.equal(answer('keptChangeDecision', 'what the phone had is not known'), 'refuseChanged')
  assert.equal(answer('keptChangeDecision', 'a new booking somebody deleted'), 'gone')
})
