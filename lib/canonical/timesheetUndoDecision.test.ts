/** P785 (1.173.0): Cancel changes puts back the decision an entry itself holds, not only its review. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  timesheetEntryDecision, timesheetEntryEffectiveAmount, timesheetEntryId, timesheetLateExtrasSummary, timesheetReviewerSessionRecords, timesheetReviewerUndoPlan, timesheetSavePlan,
} from '.'
import { at, BOSS, page, samSigns, sheet, spent, work } from './timesheetEntryRows.samples'

type Row = Record<string, unknown>
type Decision = readonly [decision: string, amount: number | null]
const LISTS = ['priceWorkEntries', 'expenseEntries'] as const

/** The stored sheet after a dotted write. */
const written = (stored: Row, set: Row, remove: readonly string[] = []): Row => {
  const out = structuredClone(stored)
  for (const [path, value] of [...Object.entries(set), ...remove.map((key) => [key, undefined] as const)]) {
    const [field, id] = path.split(/\.(.+)/).filter(Boolean)
    if (!id) out[field] = value
    else {
      const map = { ...(out[field] as Row) }
      if (value === undefined) delete map[id]
      else map[id] = value
      out[field] = map
    }
  }
  return out
}
const decided = (from: Row, id: string, [managerDecision, managerRevisedAmount]: Decision): Row => ({
  ...from,
  ...Object.fromEntries(LISTS.map((list) => [list, (from[list] as Row[]).map((row) => (row.id === id ? { ...row, managerDecision, managerRevisedAmount } : row))])),
})
const saves = (stored: Row, loaded: Row, next: Row, makingChanges = false): Row => {
  const made = timesheetSavePlan(JSON.parse(JSON.stringify({ ...BOSS, stored, loaded, next, makingChanges })) as never)
  assert.equal(made.refusal, null)
  return written(stored, made.update, made.deleteKeys)
}
const pays = (stored: Row, id: string): [string, number] => {
  const list = LISTS.find((key) => (stored[key] as Row[]).some((row) => row.id === id))!
  const row = (stored[list] as Row[]).find((entry) => entry.id === id)!
  const read = timesheetEntryDecision(stored, row as never, list === 'priceWorkEntries' ? 'priceWork' : 'expense')
  return [read.decision, timesheetEntryEffectiveAmount(read.decision, read.revisedAmount ?? undefined, row.amount as number)]
}
/** Cancel changes, as every app writes it: the plan's reviews and entries in one write. */
const cancelled = (stored: Row): Row => {
  const plan = timesheetReviewerUndoPlan({ sheet: stored, bookings: [], timeZone: 'Europe/London' })
  const lists = Object.fromEntries([...new Set(plan.entries.map((entry) => entry.list))].map((list) => [list, structuredClone(stored[list]) as Row[]]))
  for (const entry of plan.entries) lists[entry.list][entry.index] = { ...lists[entry.list][entry.index], ...entry.set }
  return written(stored, { ...plan.reviews.set, ...lists }, [...plan.reviews.remove, ...plan.removeRecordKeys.map((key) => `reviewerBookingEdits.${key}`)])
}
const signs = { managerSignedAt: at(12), managerSignedByName: 'Al', managerSignedByUserId: 'BOSS', managerSignatureImageBase64: 'YWw=' }
const entries = { ...samSigns, expenseEntries: [spent('E0', 7), spent('E1', 12.5)], priceWorkEntries: [work('P1', 100)] }
const signedOff = (first: Decision) => {
  const next = { ...['E0', 'E1', 'P1'].reduce((from, id) => decided(from, id, first), page(entries) as Row), ...signs }
  const stored = saves(sheet(entries), page(entries), next)
  // The page holds the reviews it has just saved.
  return { next: { ...next, extraEntryReviews: stored.extraEntryReviews } as Row, stored }
}

const APPROVED: Decision = ['approved', null]
const DECLINED: Decision = ['declined', null]

test('P785: a decision changed in Make changes and cancelled pays what the signed-off sheet paid', () => {
  const paid = { approved: { E1: 12.5, P1: 100 }, declined: { E1: 0, P1: 0 }, edited: { E1: 5, P1: 5 } } as const
  for (const first of [APPROVED, DECLINED, ['edited', 5]] as const) {
    for (const then of [APPROVED, DECLINED, ['edited', 5], ['edited', 3], ['edited', 200]] as Decision[]) {
      for (const id of ['E1', 'P1'] as const) {
        const { next, stored } = signedOff(first)
        const before = pays(stored, id)
        assert.equal(before[1], paid[first[0]][id])
        const changed = saves(stored, next, decided(next, id, then), true)
        const back = cancelled(changed)
        const name = `${id}: ${first} then ${then}`
        assert.deepEqual(pays(back, id), before, name)
        // The sheet is as it was signed off, every field of it, so it does not ask for another sign-off.
        assert.deepEqual([back.priceWorkEntries, back.expenseEntries, back.extraEntryReviews], [stored.priceWorkEntries, stored.expenseEntries, stored.extraEntryReviews], name)
        assert.deepEqual([timesheetLateExtrasSummary(back).signedEntriesChanged, timesheetReviewerSessionRecords(back).length], [false, 0], name)
      }
    }
  }
})

test('P785: only the entries decided in the session are touched, and a second change keeps the first values', () => {
  const { next, stored } = signedOff(APPROVED)
  const once = decided(next, 'E1', DECLINED)
  const twice = decided(once, 'E1', ['edited', 5])
  const changed = saves(saves(stored, next, once, true), once, twice, true)
  const plan = timesheetReviewerUndoPlan({ sheet: changed, bookings: [] })
  assert.deepEqual(plan.entries, [{ list: 'expenseEntries', index: 1, id: 'E1', set: { managerDecision: 'approved', managerRevisedAmount: null } }])
  assert.deepEqual(pays(cancelled(changed), 'E1'), ['approved', 12.5])
  // Nothing changed: nothing to write.
  assert.deepEqual(timesheetReviewerUndoPlan({ sheet: stored, bookings: [] }).entries, [])
})

test('P785: a change made before 1.173.0 is put back from the review it replaced; with neither known the entry stays', () => {
  const { next, stored } = signedOff(APPROVED)
  const changed = saves(stored, next, decided(next, 'E1', DECLINED), true)
  const [record, ...more] = timesheetReviewerSessionRecords(changed)
  assert.deepEqual([(record.value as Row).entryId, more.length], ['E1', 0])
  assert.deepEqual((record.value as Row).beforeEntry, { managerDecision: 'approved', managerRevisedAmount: null })
  const old = (over: Row): Row => {
    const { beforeEntry: _new, ...value } = record.value as Row
    return { ...changed, reviewerBookingEdits: { [record.key]: { ...value, ...over } } }
  }
  assert.deepEqual(pays(cancelled(old({})), 'E1'), ['approved', 12.5])
  assert.deepEqual(timesheetReviewerUndoPlan({ sheet: old({ before: null }), bookings: [] }).entries, [])
  // An entry removed since, or a sheet with no lists, never breaks the rest.
  assert.deepEqual(timesheetReviewerUndoPlan({ sheet: { ...changed, expenseEntries: undefined }, bookings: [] }).entries, [])
})

test('P785: a sheet that held no reviews before holds none after, so an amount raised on the entry itself is paid', () => {
  const own = { ...entries, ...signs, expenseEntries: [spent('E1', 12.5, { managerDecision: 'edited', managerRevisedAmount: 20 }), spent('E2', 30, { managerDecision: 'edited', managerRevisedAmount: 45 })], priceWorkEntries: [] }
  const seen = page(own) as Row
  const changed = saves(sheet(own), seen, decided(seen, 'E1', DECLINED), true)
  const back = cancelled(changed)
  assert.deepEqual([pays(changed, 'E1')[1], pays(back, 'E1')[1], pays(back, 'E2')[1], back.extraEntryReviews], [0, 20, 45, undefined])
  // One that held reviews, even an empty map, keeps it: a raised amount nobody reviewed is still not paid.
  const empty = cancelled(saves(sheet({ ...own, extraEntryReviews: {} }), { ...seen, extraEntryReviews: {} }, decided({ ...seen, extraEntryReviews: {} }, 'E1', DECLINED), true))
  assert.deepEqual([pays(empty, 'E1')[1], empty.extraEntryReviews], [12.5, {}])
  // Two entries under one id, both raised to £200 here: both are put back, so the sheet holds no reviews again and £200 is not paid.
  const twice = { ...own, expenseEntries: [spent('E1', 12.5), spent('E1', 7)] }
  const open = page(twice) as Row
  const left = cancelled(saves(sheet(twice), open, decided(open, 'E1', ['edited', 200]), true))
  assert.deepEqual([left.extraEntryReviews, (left.expenseEntries as Row[]).map((row) => [row.managerDecision, row.managerRevisedAmount])], [undefined, [[null, null], [null, null]]])
})

test('P785: an entry stored without an id is found by the id every app gives it', () => {
  const { id: _none, ...bare } = spent('', 12.5, { managerDecision: 'approved' })
  const own = { ...entries, ...signs, expenseEntries: [bare], priceWorkEntries: [], extraEntryReviews: {} }
  const id = timesheetEntryId(BOSS.documentId, 'expense', 0, bare)
  const seen = page({ ...own, expenseEntries: [{ ...bare, id }] }) as Row
  const changed = saves(sheet(own), seen, decided(seen, id, DECLINED), true)
  assert.deepEqual([pays(changed, id)[1], pays(cancelled(changed), id)[1]], [0, 12.5])
})

test('P785: an entry an old app decided inside the entry alone gets that back', () => {
  const legacy = sheet({ ...entries, ...signs, expenseEntries: [spent('E1', 12.5, { managerDecision: 'edited', managerRevisedAmount: 9 })], priceWorkEntries: [] })
  const seen = page({ ...entries, ...signs, expenseEntries: [spent('E1', 12.5, { managerDecision: 'edited', managerRevisedAmount: 9 })], priceWorkEntries: [] }) as Row
  const changed = saves(legacy, seen, decided(seen, 'E1', DECLINED), true)
  assert.deepEqual([pays(legacy, 'E1')[1], pays(changed, 'E1')[1], pays(cancelled(changed), 'E1')[1]], [9, 0, 9])
})
