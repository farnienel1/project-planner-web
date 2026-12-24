import assert from 'node:assert/strict'
import test from 'node:test'
import { taskSearch, type TaskSearchRow } from './index'

// P153: the search box of the task list, as web decided it (`TaskList.tsx`).

/** Web's own code before this rule. */
function before(rows: TaskSearchRow[], search: string): TaskSearchRow[] {
  const q = search.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((row) =>
    [row.title as string, row.details ?? '', row.siteName ?? '', row.jobNumber ?? '', ...(row.assigneeNames ?? [])].some((text) => text.toLowerCase().includes(q))
  )
}

const rows: TaskSearchRow[] = [
  { title: 'Fit sockets', details: 'Second floor, C12 board', jobNumber: 'C123', siteName: 'Station Rd', assigneeNames: ['Pat Lee', 'Sam Fox'] },
  { title: 'Order cable', details: null, jobNumber: 'S9', siteName: 'Mill Lane', assigneeNames: [] },
  { title: 'Ring Pat', jobNumber: undefined, siteName: undefined, assigneeNames: ['Removed user'] },
  { title: 'ÉTAGE deux', details: '', jobNumber: '', siteName: 'Station Works', assigneeNames: ['Ann  Bell'] },
]

test('P153: the same tasks as web’s own code, in the same order', () => {
  const words = ['', ' ', 'pat', ' PAT ', 'station', 'c12', 'C123', 'lane', 'removed', 'étage', 'ann bell', 'ann  bell', 'pat lee sam', 'null', 'undefined', 'zz', '.', 'fox', 'd f']
  for (const search of words) assert.deepEqual(taskSearch(rows, search), before(rows, search), search)
  assert.deepEqual(taskSearch(rows, ' PAT ').map((row) => row.title), ['Fit sockets', 'Ring Pat'])
})

test('P153: every place it looks, and no rows', () => {
  for (const search of ['sockets', 'board', 'c123', 'station rd', 'sam']) assert.equal(taskSearch(rows, search)[0], rows[0], search)
  assert.deepEqual([taskSearch(null, 'x'), taskSearch(rows, null)], [[], rows])
})
