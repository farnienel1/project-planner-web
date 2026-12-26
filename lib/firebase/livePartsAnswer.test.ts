import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLiveParts } from '@/lib/firebase/livePartsAnswer'

type Row = { id: string; rate: number }
const server = (rows: Row[], changed = rows.length) => ({ rows, changed, fromServer: true })
const memory = (rows: Row[]) => ({ rows, changed: rows.length, fromServer: false })

function open(parts: string[]) {
  const seen: Row[][] = []
  return { seen, live: createLiveParts<Row>(parts, (rows) => seen.push(rows)) }
}

test('nothing is handed on before the server has answered every query; an empty answer is an answer', () => {
  const { seen, live } = open(['a', 'b'])
  live.snapshot('a', memory([{ id: '1', rate: 200 }]))
  live.snapshot('b', server([]))
  assert.deepEqual(seen, [])
  live.snapshot('a', server([{ id: '1', rate: 200 }], 0))
  assert.deepEqual(seen, [[{ id: '1', rate: 200 }]])
})

test('a rate saved on another device is handed on whole while the page is open', () => {
  const { seen, live } = open(['a', 'b'])
  live.snapshot('a', server([{ id: '1', rate: 200 }]))
  live.snapshot('b', server([{ id: '9', rate: 150 }]))
  live.snapshot('a', server([{ id: '1', rate: 200 }, { id: '2', rate: 220 }], 1))
  assert.deepEqual(seen.at(-1), [{ id: '1', rate: 200 }, { id: '2', rate: 220 }, { id: '9', rate: 150 }])
})

test('without a connection the last answer stands, and the first answer afterwards brings what was missed', () => {
  const { seen, live } = open(['a'])
  live.snapshot('a', server([{ id: '1', rate: 200 }]))
  live.snapshot('a', { rows: [{ id: '1', rate: 200 }], changed: 0, fromServer: false })
  live.snapshot('a', { rows: [{ id: '1', rate: 200 }], changed: 0, fromServer: true })
  assert.equal(seen.length, 1)
  live.snapshot('a', memory([{ id: '1', rate: 210 }]))
  assert.equal(seen.length, 1)
  live.snapshot('a', { rows: [{ id: '1', rate: 210 }], changed: 0, fromServer: true })
  assert.deepEqual(seen.at(-1), [{ id: '1', rate: 210 }])
})

test('a refused query holds no rows and never empties the others', () => {
  const { seen, live } = open(['a', 'b'])
  live.snapshot('a', server([{ id: '1', rate: 200 }]))
  live.refused('b')
  assert.deepEqual(seen, [[{ id: '1', rate: 200 }]])
})

test('the timesheet pages listen to pay rates, working hours and payment runs, and never read them just once', () => {
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  assert.match(hub, /watchWholeDayRateHistory\(/)
  assert.match(hub, /useTimesheetOrgSettings\(/)
  assert.doesNotMatch(hub, /loadOperativeDayRateHistoryOrNull|loadOrganizationDetails\(/)
})
