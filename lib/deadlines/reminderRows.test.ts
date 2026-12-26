/** Rulebook §13 (point 67): the reminder rows of a deadline saved on the website, on the in-memory Firestore. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlineReminderRowPlan, notificationDocumentId, parseDeadlineItem } from '../canonical/index.ts'
import type { User } from '../../types/index.ts'
import type { Deadline } from './types.ts'
import { FakeTimestamp, hidden, loadWithFakeFirestore, refused, resetFirestore, serverSays, signInAs, store, trouble } from '../testing/firestoreFake.ts'

const { saveDeadlineReminderRows } = loadWithFakeFirestore<typeof import('./notify.ts')>('../deadlines/notify.ts')
const { deadlineFromDocument, deadlineToDocument } = loadWithFakeFirestore<typeof import('./document.ts')>('../deadlines/document.ts')

const ID = '3F2504E0-4F89-41D3-9A0C-0305E82C3301'
const ZONE = 'Europe/London'
const person = (id: string, over = {}) => ({ id, email: `${id}@example.test`, isActive: true, passwordSet: true, role: 'operative', ...over }) as unknown as User
const users = [person('u-one'), person('u-two', { formerUserIds: ['old-two'] }), person('u-admin', { role: 'admin' }), person('u-mgr', { role: 'manager', permissions: { manager: true } })]
const [admin, manager] = [users[2], users[3]]
/** A day from today, as "YYYY-MM-DD" and as its noon. */
const noon = (days: number) => new Date(new Date().setUTCHours(12, 0, 0, 0) + days * 86_400_000)
const key = (days: number) => noon(days).toISOString().slice(0, 10)

function deadline(due: number, over: Partial<Deadline> = {}, first = due): Deadline {
  const item = parseDeadlineItem(
    { id: ID, title: 'First fix', status: 'inProgress', due: noon(due), reminderDaysBefore: 2, assigneeUserIds: ['u-one'], history: [{ id: 'h', type: 'created', at: noon(-9), author: 'Pat', due: noon(first) }] },
    { projectId: 'JOB-1' }
  )
  assert.ok(item)
  return { ...deadlineFromDocument(item), ...over }
}

/** As the security rules: a row that stands is written over by nobody, and somebody who is no admin reads no other's. */
async function save(next: Deadline, previous: Deadline | null = null, actor = admin) {
  signInAs(actor.id)
  const standing = [...store].filter(([at]) => at.includes('/notifications/'))
  if (actor !== admin) {
    for (const [at, row] of standing) {
      refused.add(at)
      if (row.userId !== actor.id) hidden.add(at)
    }
  }
  await saveDeadlineReminderRows({ organizationId: 'org', previous, deadline: next, projectName: 'Station Road', timeZone: ZONE, actor, users, operatives: [] })
  refused.clear()
  hidden.clear()
}
/** An installed iPhone opens the job's Deadlines: the rows of the live rule, and one that stands is left alone. */
function olderIPhone(item: Deadline) {
  const input = { organizationId: 'org', deadline: deadlineToDocument(item), jobName: 'Station Road', timeZone: ZONE, roster: users } as unknown as Parameters<typeof deadlineReminderRowPlan>[0]
  for (const { path: at, set } of deadlineReminderRowPlan(input)) if (!store.has(at)) store.set(at, { ...set, createdAt: FakeTimestamp.fromMillis(Number(set.createdAt)) })
}
const path = (id: string) => `organizations/org/notifications/${id}`
/** "deadline_due 2026-12-30 u-one" for each stored row, by time. */
const kept = () =>
  [...store].filter(([at]) => at.includes('/notifications/')).map(([, row]) => `${row.type as string} ${(row.createdAt as { toDate?: () => Date }).toDate?.().toISOString().slice(0, 10) ?? (row.createdAt as Date).toISOString().slice(0, 10)} ${row.userId as string}`).sort()
const rowsFor = (due: number, who = 'u-one') => [`deadline_due ${key(due)} ${who}`, `deadline_reminder ${key(due - 2)} ${who}`]

test('point 67: a reminder and a due morning row for each assignee, once for a person, under the iPhone’s ids', async () => {
  resetFirestore()
  const item = deadline(10, { assigneeUserIds: ['u-one', 'old-two', 'u-two'] })
  await save(item)
  await save(item)
  assert.deepEqual(kept(), [...rowsFor(10), ...rowsFor(10, 'u-two')].sort(), 'the same day saved twice')
  assert.ok(store.has(path(notificationDocumentId(`deadlineDue|${ID}|u-one`))))
  assert.ok([...store.values()].every((row) => !('actorUserId' in row)))
})

test('point 67: an installed iPhone’s row is there already: it is left alone and nobody is told twice', async () => {
  const id = notificationDocumentId(`deadlineDue|${ID}|u-one`)
  resetFirestore({ [path(id)]: { type: 'deadline_due', userId: 'u-one', isRead: true, title: 'By the iPhone', createdAt: FakeTimestamp.fromDate(noon(10)) } })
  await save(deadline(10))
  assert.deepEqual([kept(), store.get(path(id))?.title, store.get(path(id))?.isRead], [rowsFor(10), 'By the iPhone', true])
})

test('point 67: an admin moves it and moves it back: one reminder for the right day, under the id an older iPhone looks for', async () => {
  resetFirestore()
  const steps = [deadline(10), deadline(20, {}, 10), deadline(15, {}, 10), deadline(10)]
  for (const [at, item] of steps.entries()) {
    await save(item, steps[at - 1] ?? null)
    olderIPhone(item)
    assert.deepEqual(kept(), rowsFor([10, 20, 15, 10][at]))
    assert.ok(store.has(path(notificationDocumentId(`deadlineDue|${ID}|u-one`))))
  }
})

test('point 67: a manager moves it, whom the rules let delete no notice: the new day is reminded too, once, and an admin’s next save puts it right', async () => {
  resetFirestore()
  await save(deadline(10), null, manager)
  const moved = deadline(20, {}, 10)
  await save(moved, deadline(10), manager)
  olderIPhone(moved)
  const both = [...rowsFor(10), ...rowsFor(20)].sort()
  assert.deepEqual(kept(), both)
  await save({ ...moved, title: 'First fix, plot 2' }, moved, manager)
  assert.deepEqual(kept(), both, 'saved again, not moved')
  await save(moved, moved)
  olderIPhone(moved)
  assert.deepEqual(kept(), rowsFor(20))
  await save({ ...moved, title: 'First fix, plot 2' }, moved, manager)
  assert.deepEqual(kept(), rowsFor(20), 'a manager who does not move it makes no second one beside the admin’s')
})

test('point 67: an admin moves it and a manager moves it back to its first day: that day is reminded', async () => {
  resetFirestore()
  await save(deadline(10))
  const moved = deadline(20, {}, 10)
  await save(moved, deadline(10))
  await save(deadline(10), moved, manager)
  assert.deepEqual(kept(), [...rowsFor(10), ...rowsFor(20)].sort())
  await save(deadline(10), deadline(10))
  assert.deepEqual(kept(), rowsFor(10), 'an admin’s next save leaves the right day only')
})

test('point 67: a manager moves an old deadline that says nothing of its first day', async () => {
  resetFirestore()
  const old = (due: number) => deadline(due, { history: [], originalDue: null })
  await save(old(10))
  await save(old(20), old(10), manager)
  assert.deepEqual(kept(), [...rowsFor(10), ...rowsFor(20)].sort())
})

test('point 67: a row that was shown is never touched, and the new day is still reminded, once', async () => {
  resetFirestore()
  await save(deadline(1))
  const first = path(notificationDocumentId(`deadlineReminder|${ID}|u-one`))
  store.set(first, { type: 'deadline_reminder', userId: 'u-one', relatedId: ID, isRead: true, createdAt: FakeTimestamp.fromDate(noon(-1)) })
  const moved = deadline(20, {}, 1)
  for (const previous of [deadline(1), moved]) {
    await save(moved, previous)
    olderIPhone(moved)
    assert.deepEqual(kept(), [`deadline_reminder ${key(-1)} u-one`, ...rowsFor(20)].sort())
  }
  assert.equal(store.get(first)?.isRead, true)
})

test('point 67: when a row cannot be taken back, or the server gives no answer, the new day goes under its own id', async () => {
  const [due, reminder] = ['deadlineDue', 'deadlineReminder'].map((kind) => path(notificationDocumentId(`${kind}|${ID}|u-one`)))
  resetFirestore()
  await save(deadline(10))
  for (const at of [due, reminder]) refused.add(at)
  await save(deadline(20, {}, 10), deadline(10))
  assert.deepEqual(kept(), [...rowsFor(10), ...rowsFor(20)].sort(), 'the delete is refused')
  await save(deadline(20, {}, 10), deadline(20, {}, 10))
  assert.deepEqual(kept(), rowsFor(20), 'the next save takes it back')

  resetFirestore()
  await save(deadline(10))
  trouble.lostAnswers = 1
  await save(deadline(20, {}, 10), deadline(10))
  assert.deepEqual(kept(), rowsFor(20), 'an answer lost on the way')

  resetFirestore()
  await save(deadline(10))
  serverSays.set('organizations/org/notifications', 'unavailable')
  await save(deadline(20, {}, 10), deadline(10))
  serverSays.clear()
  assert.deepEqual(kept(), [...rowsFor(10), ...rowsFor(20)].sort(), 'no connection to read them')
})

test('point 67: somebody who joins after a move has one reminder under the usual id, whoever saves', async () => {
  for (const actor of [admin, manager]) {
    resetFirestore()
    await save(deadline(10))
    const moved = deadline(20, {}, 10)
    await save(moved, deadline(10))
    const joined = { ...moved, assigneeUserIds: ['u-one', 'u-two'] }
    await save(joined, moved, actor)
    olderIPhone(joined)
    assert.deepEqual(kept(), [...rowsFor(20), ...rowsFor(20, 'u-two')].sort())
  }
})

test('point 67: finished early, what was still to come is taken back and what was shown stays', async () => {
  resetFirestore()
  const shown = notificationDocumentId(`deadlineReminder|${ID}|u-one`)
  await save(deadline(1))
  assert.deepEqual(kept(), [`deadline_due ${key(1)} u-one`], 'the reminder’s own day is over')
  store.set(path(shown), { type: 'deadline_reminder', userId: 'u-one', relatedId: ID, createdAt: FakeTimestamp.fromDate(noon(-1)) })
  await save(deadline(1, { status: 'complete' }), deadline(1))
  assert.deepEqual(kept(), [`deadline_reminder ${key(-1)} u-one`])
})

test('point 67: no row for a day that is past, a finished deadline or one with no due day', async () => {
  resetFirestore()
  await save(deadline(-1))
  await save(deadline(10, { status: 'complete' }))
  await save(deadline(10, { due: null, history: [] }))
  assert.deepEqual(kept(), [])
  const input = { organizationId: 'org', deadline: deadlineToDocument(deadline(-1)), timeZone: ZONE, roster: users } as unknown as Parameters<typeof deadlineReminderRowPlan>[0]
  assert.equal(deadlineReminderRowPlan(input).length, 2, 'an app that does not say what time it is gets them, as before')
})
