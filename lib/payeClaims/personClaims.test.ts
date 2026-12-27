/** Rulebook 1.32.0 §26: a person's price work and expenses are whole only once every record of theirs has answered. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { listenPersonPayeClaims } = loadWithFakeFirestore<typeof import('./payeClaimsData.ts')>('../payeClaims/payeClaimsData.ts')

const OWN = 'aB3dE5gH7jK9mN1pQ3rS5tU7vW9x'
const OTHER_LOGIN = 'zY8xW6vU4tS2rQ0pO8nM6lK4jI2h'
const INVITATION = '7b1f0c2d-1111-4222-8333-444455556666'
const refused = Object.assign(new Error('no'), { code: 'permission-denied' })
const item = (id: string, date: unknown = '2026-12-10') => ({ id, data: () => ({ userId: OWN, title: id, amount: 10, date }) })
const answer = (docs: ReturnType<typeof item>[] = [], fromCache = false, changes = docs.length) => ({ docs, metadata: { fromCache, hasPendingWrites: false }, docChanges: () => Array.from({ length: changes }) })

function listen(...ids: string[]) {
  resetFirestore()
  const seen = { items: [] as string[], answered: false, refused: false, errors: [] as string[] }
  const stop = listenPersonPayeClaims(
    'org', ids, 'expense', 'Europe/London',
    (rows, reads) => Object.assign(seen, { items: rows.map((row) => row.id), ...reads }),
    (error) => {
      seen.answered = false
      seen.errors.push(error.message)
    }
  )
  assert.deepEqual(listening.map((row) => row.filters[0]), [...ids.map((id) => ['userId', '==', id]), ['personUserId', '==', ids[0]]])
  return { seen, stop, of: listening.slice(0, ids.length), stamped: listening[ids.length] }
}

test('the list grows as records answer, and is whole only when the server has answered for the last one', () => {
  const { seen, stop, of: [own, other], stamped } = listen(OWN, OTHER_LOGIN)
  own.next(answer([item('E1')]))
  stamped.next(answer([item('E1')]))
  assert.deepEqual([seen.items, seen.answered], [['E1'], false])
  other.next(answer([item('E2')], true))
  assert.deepEqual([seen.items, seen.answered], [['E1', 'E2'], false], "this browser's own copy may be only some of them")
  other.next(answer([item('E2'), item('E3')]))
  assert.deepEqual([seen.items, seen.answered, seen.refused, seen.errors], [['E1', 'E2', 'E3'], true, false, []])
  stop()
  assert.ok(listening.every((row) => row.stopped))
})

test("on a person's own page the rules refuse the other login: that is said; an old invitation's id holds nothing and is not", () => {
  const two = listen(OWN, OTHER_LOGIN)
  two.of[0].next(answer([item('E1')]))
  two.stamped.error!(refused)
  assert.equal(two.seen.answered, false)
  two.of[1].error!(refused)
  assert.deepEqual([two.seen.items, two.seen.answered, two.seen.refused, two.seen.errors], [['E1'], true, true, []])
  const invited = listen(OWN, INVITATION)
  invited.of[0].next(answer([item('E1')]))
  invited.stamped.error!(refused)
  invited.of[1].error!(refused)
  assert.deepEqual([invited.seen.answered, invited.seen.refused], [true, false])
})

test('a line manager may read what is stamped with the person, but an item added under the other login is stamped with that one: said too', () => {
  const { seen, of: [own, other], stamped } = listen(OWN, OTHER_LOGIN)
  other.error!(refused)
  own.next(answer([item('E1')]))
  stamped.next(answer([item('E1'), item('E2')]))
  assert.deepEqual([seen.items, seen.answered, seen.refused], [['E1', 'E2'], true, true])
  const invited = listen(OWN, INVITATION)
  invited.of[1].error!(refused)
  invited.of[0].next(answer([item('E1')]))
  invited.stamped.next(answer([item('E1')]))
  assert.deepEqual([invited.seen.answered, invited.seen.refused], [true, false])
})

test('any other failure, a refused own record, and a day on no calendar are said, and the list is never whole', () => {
  const failed = listen(OWN, OTHER_LOGIN)
  failed.of[0].next(answer([item('E1')]))
  failed.stamped.next(answer())
  failed.of[1].error!(new Error('offline'))
  assert.deepEqual([failed.seen.answered, failed.seen.errors], [false, ['offline']])
  const own = listen(OWN)
  own.stamped.next(answer())
  own.of[0].error!(refused)
  assert.deepEqual([own.seen.answered, own.seen.errors.length], [false, 1])
  const day = listen(OWN, OTHER_LOGIN)
  day.of[0].next(answer())
  day.stamped.next(answer())
  day.of[1].next(answer([item('E9', { seconds: 9e13 })]))
  assert.deepEqual([day.seen.answered, day.seen.errors.length], [false, 1])
  day.of[1].next(answer([item('E9')]))
  assert.deepEqual([day.seen.answered, day.seen.items], [true, ['E9']])
})

test('the total and Generate wait for it, and a refused record is said on the page', () => {
  const page = readFileSync(new URL('../../components/overtime/PayeClaimsScreen.tsx', import.meta.url), 'utf8')
  assert.match(page, /const ready = loaded && payeClaimReportReady\(inRange\)/)
  assert.match(page, /\{loaded && inRange\.length > 0 \? \(\s*<p className="small">\s*<b>Total/)
  assert.match(page, /setLoaded\(answered\)\s+if \(answered\) setError\(refused \? 'Items added under another login could not be read, so the total may be too small\.' : null\)/)
})
