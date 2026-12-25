import { test } from 'node:test'
import assert from 'node:assert/strict'
import { serializeDeadline } from './codec.ts'
import { DEADLINE_SAVE_TIMEOUT_MESSAGE, createDeadlineSaver, deadlinesFromRows } from './deadlineSaver.ts'
import type { DeadlineEdit, DeadlineTransaction } from './deadlineSaver.ts'
import { deadlineFormChange, deadlineFormOverNewer, deadlineFormValues } from './editForm.ts'
import type { DeadlineFormValues } from './editForm.ts'
import { applyCreatedHistory, pressedDeadline, progressPercent, rescheduleDeadline, withFileAttached } from './logic.ts'
import type { Deadline } from './types.ts'

const JOB = 'JOB-1'
const NOW = new Date('2026-06-11T11:00:00Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

function deadline(id: string, title: string, fields: Partial<Deadline> = {}): Deadline {
  const row: Deadline = {
    id, title, location: 'Ground', locations: ['Ground'], trade: 'General', detail: null, start: null, due: new Date('2026-07-01T23:00:00Z'), completedAt: null,
    assignees: [], assigneeUserIds: [], company: null, status: 'inProgress', progress: 0.25, isCritical: false, dependsOn: [],
    blockedReason: null, reminderDaysBefore: 2, originalDue: null, history: [], contextKind: 'Project', projectId: JOB,
    createdByUserId: 'user-1', fileURL: null, fileName: null, siteAuditId: null, siteAuditTitle: null, ...fields,
  }
  return applyCreatedHistory(row, 'Pat Lee', NOW)
}

/** One job's stored list, read and written as a Firestore transaction does. */
function stored(...rows: Deadline[]) {
  const store = { items: rows.map(serializeDeadline) as unknown[], writes: 0 }
  const transaction: DeadlineTransaction = async (decide) => {
    await new Promise((resolve) => setTimeout(resolve, 2))
    const write = decide(store.items)
    if (!write) return
    store.items = write.items
    store.writes += 1
  }
  return {
    transaction,
    /** The write reaches the server and the answer never comes back. */
    answerLost: (async (decide) => {
      await transaction(decide)
      await new Promise(() => {})
    }) as DeadlineTransaction,
    get writes() {
      return store.writes
    },
    list: () => deadlinesFromRows(store.items, JOB),
    one(id: string): Deadline {
      const found = this.list().find((row) => row.id === id)
      assert.ok(found, id)
      return found
    },
    /** Somebody else's save. */
    elsewhere(id: string, change: ((row: Deadline) => Deadline) | null) {
      store.items = this.list().flatMap((row) => (row.id !== id ? [serializeDeadline(row)] : change ? [serializeDeadline(change(row))] : []))
    },
  }
}

const press = (opened: Deadline, percent: number, minute = 1): DeadlineEdit => ({
  id: opened.id,
  opened,
  change: (from) => pressedDeadline({ progress: percent }, 'Pat Lee', at(minute))(from ?? opened),
})
const progressLines = (row: Deadline) => row.history.flatMap((line) => (line.kind.type === 'progress' ? [line.kind.progress] : []))
const failed = (message: string) => (error: unknown) => error instanceof Error && error.message === message

test('two quick presses on one deadline are both saved', async () => {
  const job = stored(deadline('D1', 'First fix'), deadline('D2', 'Second fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  // The second press comes before the first has saved, so both start from the copy on the screen.
  const [first, second] = await Promise.all([
    save('job', JOB, press(shown, 50, 1), job.transaction),
    save('job', JOB, press(shown, 75, 2), job.transaction),
  ])
  assert.equal(first.refused, null)
  assert.equal(second.refused, null)
  assert.equal(progressPercent(job.one('D1')), 75)
  assert.deepEqual(progressLines(job.one('D1')), [75, 50])
  assert.equal(second.saved && progressPercent(second.saved), 75)
  assert.deepEqual(second.items.map((row) => row.id).sort(), ['D1', 'D2'])
})

test('the same press again changes nothing more', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  await Promise.all([save('job', JOB, press(shown, 50), job.transaction), save('job', JOB, press(shown, 50, 2), job.transaction)])
  assert.deepEqual(progressLines(job.one('D1')), [50])
  const complete: DeadlineEdit = { id: 'D1', opened: shown, change: (from) => pressedDeadline('complete', 'Pat Lee', at(3))(from ?? shown) }
  await Promise.all([save('job', JOB, complete, job.transaction), save('job', JOB, complete, job.transaction)])
  assert.equal(job.one('D1').history.filter((line) => line.kind.type === 'completed').length, 1)
  assert.equal(job.writes, 2)
})

test('somebody else changing the deadline between two presses is still refused, with their copy', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  await save('job', JOB, press(shown, 50), job.transaction)
  job.elsewhere('D1', (row) => ({ ...row, title: 'First fix, block B' }))
  const second = await save('job', JOB, press(shown, 75), job.transaction)
  assert.match(second.refused?.message ?? '', /^Not saved — changed or deleted on another device/)
  assert.equal(second.refused?.current?.title, 'First fix, block B')
  assert.equal(progressPercent(job.one('D1')), 50)
  assert.equal(job.one('D1').title, 'First fix, block B')
})

test('somebody else putting the first copy back is their change too, never our later one', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  await save('job', JOB, press(shown, 50), job.transaction)
  job.elsewhere('D1', () => shown)
  const result = await save('job', JOB, press(shown, 75), job.transaction)
  assert.equal(result.refused, null)
  assert.deepEqual(progressLines(job.one('D1')), [75])
})

test('a deadline deleted elsewhere never comes back, and two people keep their edits to different deadlines', async () => {
  const job = stored(deadline('D1', 'First fix'), deadline('D2', 'Second fix'))
  const { save } = createDeadlineSaver()
  const [one, two] = [job.one('D1'), job.one('D2')]
  await save('job', JOB, press(one, 50), job.transaction)
  job.elsewhere('D1', null)
  const gone = await save('job', JOB, press(one, 75), job.transaction)
  assert.equal(gone.refused?.current, null)
  assert.ok(gone.refused?.message)
  assert.deepEqual(job.list().map((row) => row.id), ['D2'])
  // A save with nothing changed says it is gone too.
  const same = await save('job', JOB, { id: 'D1', opened: one, change: (from) => from ?? one }, job.transaction)
  assert.deepEqual(same.refused, { message: 'Not saved — changed or deleted on another device: First fix. Check it and try again.', current: null })
  const other = await save('job', JOB, press(two, 50), job.transaction)
  assert.equal(other.refused, null)
  assert.deepEqual(job.list().map((row) => [row.id, progressPercent(row)]), [['D2', 50]])
})

test('a save whose answer was lost can be made again, once', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver(30)
  const shown = job.one('D1')
  await assert.rejects(save('job', JOB, press(shown, 50), job.answerLost), failed(DEADLINE_SAVE_TIMEOUT_MESSAGE))
  assert.equal(progressPercent(job.one('D1')), 50)
  const again = await save('job', JOB, press(shown, 50, 2), job.transaction)
  assert.equal(again.refused, null)
  assert.deepEqual(progressLines(job.one('D1')), [50])
})

test('people added in a save whose answer was lost are still put on the job when it is saved again', async () => {
  const db = stored(deadline('d-1', 'Bookings'))
  const saver = createDeadlineSaver(30)
  const opened = db.one('d-1')
  const edit: DeadlineEdit = { id: 'd-1', opened, change: (from) => ({ ...from!, assignees: ['Bob Hill'], assigneeUserIds: ['u-bob'] }) }
  await assert.rejects(saver.save(JOB, JOB, edit, db.answerLost))
  const again = await saver.save(JOB, JOB, edit, db.transaction)
  assert.equal(again.refused, null)
  assert.deepEqual(again.assignments?.value, ['u-bob'])
  assert.equal(db.writes, 1)
})

test('a new deadline tried again after a lost answer is one deadline', async () => {
  const job = stored()
  const { save } = createDeadlineSaver(30)
  const create = (title: string): DeadlineEdit => ({ id: 'N1', opened: null, change: form('N1', null, { title }) })
  await assert.rejects(save('job', JOB, create('Second floor'), job.answerLost), failed(DEADLINE_SAVE_TIMEOUT_MESSAGE))
  const again = await save('job', JOB, create('Second floor WC'), job.transaction)
  assert.equal(again.refused, null)
  assert.deepEqual(job.list().map((row) => row.title), ['Second floor WC'])
  assert.equal(job.one('N1').history.filter((line) => line.kind.type === 'created').length, 1)
})

test('a save that never reached the server is not reported as saved, and writes nothing later', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver(20)
  const shown = job.one('D1')
  let release = () => {}
  const late: Promise<unknown>[] = []
  const slow: DeadlineTransaction = (decide) => {
    const run = new Promise<void>((resolve) => (release = resolve)).then(() => job.transaction(decide))
    late.push(run.catch(() => {}))
    return run
  }
  await assert.rejects(save('job', JOB, press(shown, 50), slow), failed(DEADLINE_SAVE_TIMEOUT_MESSAGE))
  release()
  await Promise.all(late)
  assert.equal(job.writes, 0)
  assert.equal(progressPercent(job.one('D1')), 25)
  await save('job', JOB, press(shown, 50), job.transaction)
  assert.deepEqual(progressLines(job.one('D1')), [50])
})

test('a save that fails does not stop the next one, and other jobs do not wait', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const other = stored(deadline('D9', 'Roof'))
  const { save } = createDeadlineSaver()
  const order: string[] = []
  const shown = job.one('D1')
  const refusal = save('job', JOB, press(shown, 50), async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
    order.push('first')
    throw new Error('Missing or insufficient permissions.')
  })
  const next = save('job', JOB, press(shown, 75), job.transaction).then(() => order.push('second'))
  const elsewhere = save('other', JOB, press(other.one('D9'), 50), other.transaction).then(() => order.push('other job'))
  await assert.rejects(refusal, failed('Missing or insufficient permissions.'))
  await Promise.all([next, elsewhere])
  assert.deepEqual(order, ['other job', 'first', 'second'])
  assert.deepEqual(progressLines(job.one('D1')), [75])
})

test('a list changed while the save runs is read again', async () => {
  const job = stored(deadline('D1', 'First fix'), deadline('D2', 'Second fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  const contended: DeadlineTransaction = async (decide) => {
    decide(job.list().map(serializeDeadline))
    job.elsewhere('D2', (row) => ({ ...row, title: 'Second fix, block B' }))
    await job.transaction(decide)
  }
  const result = await save('job', JOB, press(shown, 50), contended)
  assert.equal(result.refused, null)
  assert.deepEqual(progressLines(job.one('D1')), [50])
  assert.equal(job.one('D2').title, 'Second fix, block B')
})

test('moving the due day twice quickly keeps both moves in the history', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const shown = job.one('D1')
  const move = (day: string, minute: number): DeadlineEdit => ({
    id: 'D1',
    opened: shown,
    change: (from) => rescheduleDeadline(from ?? shown, new Date(`${day}T23:00:00Z`), 'Weather', 'Pat Lee', at(minute)) ?? shown,
  })
  await Promise.all([save('job', JOB, move('2026-07-05', 1), job.transaction), save('job', JOB, move('2026-07-08', 2), job.transaction)])
  assert.equal(job.one('D1').history.filter((line) => line.kind.type === 'rescheduled').length, 2)
  assert.equal(job.one('D1').due.toISOString(), '2026-07-08T23:00:00.000Z')
})

// ---------------------------------------------------------------------------------------------------------------
// The New / Edit form
// ---------------------------------------------------------------------------------------------------------------

const PEOPLE = [
  { id: 'u-sam', name: 'Sam Lee' },
  { id: 'u-ann', name: 'Ann Cole' },
]

function form(id: string, opened: Deadline | null, typed: Partial<DeadlineFormValues>, minute = 5) {
  return deadlineFormChange({
    id,
    opened,
    values: { ...deadlineFormValues(opened), ...(opened ? {} : { start: null, due: '2026-07-02' }), ...typed },
    people: PEOPLE,
    audits: [],
    contextKind: 'Project',
    pickedFileName: null,
    by: { author: 'Pat Lee', atMs: at(minute).getTime(), newIds: ['H1', 'H2', 'H3'] },
  })
}

test('the edit form can be saved again after a refusal, with what was typed and their change', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const opened = job.one('D1')
  job.elsewhere('D1', (row) => ({ ...row, detail: 'Risers only', assigneeUserIds: ['u-ann'], assignees: ['Ann Cole'] }))
  const typed: DeadlineFormValues = { ...deadlineFormValues(opened), title: 'First fix WC' }
  const refused = await save('job', JOB, { id: 'D1', opened, change: form('D1', opened, typed) }, job.transaction)
  const newer = refused.refused?.current
  assert.ok(newer)
  // The form now shows the newer copy with what was typed kept, and is saved from it.
  const { form: values, both } = deadlineFormOverNewer(opened, typed, newer)
  assert.deepEqual(both, [])
  const again = await save('job', JOB, { id: 'D1', opened: newer, change: form('D1', newer, values) }, job.transaction)
  assert.equal(again.refused, null)
  const now = job.one('D1')
  assert.equal(now.title, 'First fix WC')
  assert.equal(now.detail, 'Risers only')
  assert.deepEqual(now.assigneeUserIds, ['u-ann'])
})

test('the edit form saved right after a press keeps the press', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver()
  const opened = job.one('D1')
  const [, edited] = await Promise.all([
    save('job', JOB, press(opened, 75), job.transaction),
    save('job', JOB, { id: 'D1', opened, change: form('D1', opened, { title: 'First fix WC' }) }, job.transaction),
  ])
  assert.equal(edited.refused, null)
  assert.equal(job.one('D1').title, 'First fix WC')
  assert.equal(progressPercent(job.one('D1')), 75)
})

test('an edit whose answer was lost is saved again from the copy that was stored', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver(30)
  const opened = job.one('D1')
  const edit = (title: string, people: string[]): DeadlineEdit => ({ id: 'D1', opened, change: form('D1', opened, { title, people }) })
  await assert.rejects(save('job', JOB, edit('First fix WC', ['u-sam']), job.answerLost), failed(DEADLINE_SAVE_TIMEOUT_MESSAGE))
  const again = await save('job', JOB, edit('First fix WCs', ['u-sam']), job.transaction)
  assert.equal(again.refused, null)
  assert.equal(job.one('D1').title, 'First fix WCs')
  assert.equal(job.one('D1').history.filter((line) => line.kind.type === 'assigned').length, 1)
})

test('P793: a file saved without an answer is not called theirs after a colleague changes the title', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const { save } = createDeadlineSaver(30)
  const opened = job.one('D1')
  const mine = { name: 'mine.pdf', url: 'orgs/o/deadlines/mine.pdf' }
  const typed = { ...deadlineFormValues(opened), detail: 'Risers only' }
  const change = form('D1', opened, typed)
  const edit: DeadlineEdit = { id: 'D1', opened, change: (from) => withFileAttached(change(from), mine.name, mine.url, 'Pat Lee', at(5)) }
  await assert.rejects(save('job', JOB, edit, job.answerLost), failed(DEADLINE_SAVE_TIMEOUT_MESSAGE))
  assert.equal(job.one('D1').fileURL, mine.url)
  const says = async (picked: { name: string; url: string | null }) => {
    const { refused } = await save('job', JOB, edit, job.transaction)
    assert.ok(refused?.current)
    return deadlineFormOverNewer(opened, typed, refused.current, picked).both
  }
  job.elsewhere('D1', (row) => ({ ...row, title: 'Theirs' }))
  assert.deepEqual(await says(mine), [])
  // Their own file over mine is named, also under the same name.
  job.elsewhere('D1', (row) => ({ ...row, fileName: mine.name, fileURL: 'orgs/o/deadlines/theirs.pdf' }))
  assert.deepEqual(await says(mine), ['file'])
})

test('rows this app cannot read are left on the list exactly as stored', async () => {
  const job = stored(deadline('D1', 'First fix'))
  const strange = { note: 'no id' }
  let rows: unknown[] = [strange, serializeDeadline(job.one('D1'))]
  const { save } = createDeadlineSaver()
  await save('job', JOB, press(job.one('D1'), 50), async (decide) => {
    rows = decide(rows)?.items ?? rows
  })
  assert.equal(rows[0], strange)
  assert.equal(rows.length, 2)
})
