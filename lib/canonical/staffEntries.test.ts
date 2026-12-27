/** Rulebook 1.202.0 §11: everybody who works in a company has an entry on Operatives or Managers. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseManagerDocument, parseOperativeDocument, qualificationRowCreateDocument, staffEntriesNeeded, staffEntryCreateDocument, taskAssigneeCandidates, worksListUnmatchedOperative } from '.'
import * as packed from './bundleEntry'
import { ANN, ED, ENTRIES, MAX, NEEDED, staffEntriesCases } from './staffEntries.samples'

test('who needs an entry, and on which list', () => {
  const expected: Record<string, unknown> = {
    'a new company: everybody, each on the list of their level': [
      { list: 'managers', userId: 'ann' },
      { list: 'operatives', userId: 'ed' },
      { list: 'managers', userId: 'max' },
    ],
    'a manager who became an operative': [{ list: 'operatives', userId: 'ed' }],
    'two accounts on one email: one entry, for the higher level': [{ list: 'managers', userId: 'sam-2' }],
    'an account that names no level is a manager': [{ list: 'managers', userId: 'lou' }],
    'an entry on an email that this company gave to somebody else is not theirs': [{ list: 'operatives', userId: 'kay' }],
  }
  for (const [name, input] of Object.entries(NEEDED)) assert.deepEqual(staffEntriesNeeded(input as never), expected[name] ?? [], name)
  assert.deepEqual(staffEntriesNeeded(null as never), [])
})

test('with the entries made, a new company can give everybody a task, and nobody needs one again', () => {
  const roster = [ANN, ED, MAX]
  const offered = (lists: { operatives: unknown[]; managers: unknown[] }) => taskAssigneeCandidates({ roster, ...lists } as never)
  const before = offered({ operatives: [], managers: [] })
  assert.deepEqual([before.operativeIds, before.managerIds], [[], []])
  const lists: { operatives: Array<{ id: string }>; managers: Array<{ id: string }> } = { operatives: [], managers: [] }
  for (const { list, userId } of staffEntriesNeeded({ roster, operatives: [], managers: [] } as never)) {
    const entry = staffEntryCreateDocument({ list, person: roster.find((row) => row.id === userId) as never, organizationId: 'ORG', privatePay: true, nowMs: 1_798_372_800_000 })
    assert.ok(entry.ok)
    const read = list === 'operatives' ? parseOperativeDocument(entry.documentId, entry.set) : parseManagerDocument(entry.documentId, entry.set)
    assert.ok(read)
    lists[list].push(read as never)
  }
  const after = offered(lists)
  assert.deepEqual(after.operativeIds, ['ed'])
  assert.equal(after.managerIds.length, 2)
  assert.deepEqual([after.goneIds, after.leftovers], [[], []])
  assert.deepEqual(staffEntriesNeeded({ roster, ...lists } as never), [])
  const viewer = { ...ED, role: { isOperativeMode: true } }
  assert.equal(worksListUnmatchedOperative({ viewer, operatives: [], jobCount: 1 } as never), true)
  assert.equal(worksListUnmatchedOperative({ viewer, operatives: lists.operatives, jobCount: 1 } as never), false)
})

test('the entry itself', () => {
  const made = (name: string) => {
    const entry = staffEntryCreateDocument(ENTRIES[name])
    assert.ok(entry.ok, name)
    return entry
  }
  const operative = made('on Operatives: the row a first qualification makes')
  const { list, ...asQualification } = ENTRIES['on Operatives: the row a first qualification makes']
  assert.equal(list, 'operatives')
  const first = qualificationRowCreateDocument(asQualification)
  assert.ok(first.ok)
  assert.deepEqual([operative.documentId, operative.set], [first.documentId, first.set])
  assert.equal(operative.set.dayRate, 180)
  for (const name of ['on Operatives while pay is private', 'on Managers: linked to the account, never with pay']) {
    for (const key of ['dayRate', 'hourlyRate', 'payBasis']) assert.ok(!(key in made(name).set), `${name}: ${key}`)
  }
  assert.equal(made('an operative whose own company is another one: no pay of theirs').set.dayRate, 0)
  const manager = made('on Managers: linked to the account, never with pay')
  // The iPhone keeps a manager's id as a UUID and writes it back in capitals on a task.
  assert.match(manager.documentId, /^[0-9A-F]{8}-[0-9A-F]{4}-8[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/)
  assert.deepEqual([manager.set.linkedUserId, manager.set.email, manager.set.mobileNumber], ['uJo', 'jo@site.test', '07700 900123'])
  assert.equal(made('on Managers, the company in other letters: the same document id').documentId, manager.documentId)
  assert.deepEqual(staffEntryCreateDocument(ENTRIES['no email: nothing is made']), { ok: false, errors: ['missing_email'] })
})

test('the packed script answers the contract cases the same', () => {
  for (const { function: name, name: title, input, expected } of staffEntriesCases()) {
    assert.deepEqual((packed as unknown as Record<string, (value: unknown) => unknown>)[name](input), expected, title)
  }
})
