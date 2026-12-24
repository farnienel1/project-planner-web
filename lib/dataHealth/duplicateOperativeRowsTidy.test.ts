/**
 * "Keep one row" (`duplicateOperativeRowsTidyPlan`) changes nothing for the person: the real web and rulebook readers,
 * run with both rows active and again with one switched off, over bookings, leave, rate history and tasks filed under
 * BOTH row ids and the account id. The fixtures are the timesheet (P232) and weekly report (P236) golden ones, where
 * Ada (users `u1`) already has two active rows, `op1` and `OP2`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as rules from '../canonical/index.ts'
import type { Operative } from '../../types/index.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import * as sheet from '../timesheets/p232Golden.fixtures.ts'
import { collectTimesheetPayroll } from '../timesheets/timesheetPayrollCollector.ts'
import * as report from '../weekly-report/p236Golden.fixtures.ts'
import { buildWeeklyReportData } from '../weekly-report/weeklyReportData.ts'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { parseOperative } from '../ios-parity/converters.ts'
import { operativeRowFingerprint } from './tidyDuplicateOperativeRows.ts'

type Row = Record<string, unknown> & { id: string }
const plainRow = (row: Operative) => ({ ...row }) as unknown as Row

/** The rows after the plan was written (what the transaction does). */
function afterTidy<T extends { id: string }>(rows: ReadonlyArray<T>, plan: rules.OperativeRowsTidyPlan): T[] {
  return rows.map((row) => {
    if (row.id === plan.keepRowId) return { ...row, ...plan.keepSet, updatedAt: new Date('2026-12-23T10:00:00Z') }
    const off = plan.retire.find((entry) => entry.id === row.id)
    return off ? { ...row, ...off.set, updatedAt: new Date('2026-12-23T10:00:00Z') } : row
  })
}

function planOf(input: Partial<rules.OperativeRowsTidyInput> & { rows: Row[]; users: Row[] }): rules.OperativeRowsTidyPlan {
  const plan = rules.duplicateOperativeRowsTidyPlan({
    organizationId: 'org',
    timeZone: 'Europe/London',
    ...input,
    rows: input.rows.map((row) => ({ id: row.id, data: row })),
    users: input.users.map((user) => ({ id: user.id, data: user })),
  })
  assert.ok(plan.ok, plan.ok ? '' : plan.message)
  return plan
}

const adaRows = sheet.baseOperatives.filter((row) => row.id === 'op1' || row.id === 'OP2')
const adaPlan = () => planOf({ rows: adaRows.map(plainRow), users: [sheet.roster[0] as unknown as Row] })

test('timesheet lines: bookings and rate history under both rows and the account price the same', () => {
  const plan = adaPlan()
  assert.deepEqual([plan.keepRowId, plan.retire], ['OP2', [{ id: 'op1', set: { isActive: false } }]])
  const lines = (operatives: Operative[]) =>
    collectTimesheetPayroll({
      user: sheet.roster[0],
      bookings: sheet.allBookings,
      managerSiteBookings: sheet.allManagerBookings,
      operatives,
      projects: sheet.projects,
      smallWorks: sheet.smallWorks,
      periodStart: new Date('2026-09-15T23:00:00Z'),
      periodEnd: new Date('2026-09-30T23:00:00Z'),
      payrollPolicy: DEFAULT_PAYROLL_POLICY,
      payrollPolicyState: sheet.policyState,
      timeZone: 'Europe/London',
      history: sheet.rateHistory,
      aliasUserIds: ['u1', 'U-ALIAS'],
    })
  const before = lines(sheet.baseOperatives)
  assert.ok(before.lineItems.length > 10)
  assert.deepEqual(lines(afterTidy(sheet.baseOperatives, plan)), before)
  // With no rate on the person and no history, the row's own rate is the last fallback: the same row before and after.
  const own = { ...sheet.roster[0], dayRate: undefined } as never
  const rows = sheet.baseOperatives.map((row) => (row.id === 'op1' ? { ...row, dayRate: 111 } : row.id === 'OP2' ? { ...row, dayRate: 222 } : row))
  const fallback = (operatives: Operative[]) =>
    rules.timesheetLinkedOperative({ id: 'u1', email: 'ada@x.com', ...(own as object) } as never, operatives as never)
  const pick = (operatives: Operative[]) => (fallback(operatives) as { id: string; dayRate: number } | null)
  assert.deepEqual([pick(rows)?.id, pick(rows)?.dayRate], ['OP2', 222])
  assert.deepEqual([pick(afterTidy(rows, plan))?.id, pick(afterTidy(rows, plan))?.dayRate], ['OP2', 222])
})

test('no pay change: whatever the rows, rates, histories and filed ids, an allowed tidy pays the same to the penny', () => {
  // A small seeded generator, so a failure repeats.
  let seed = 20261223
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const one = <T,>(values: readonly T[]): T => values[Math.floor(next() * values.length)]
  const maybe = <T extends object>(value: T): T | object => (next() < 0.5 ? value : {})
  const ids = ['rowA', 'ROWB', 'rowc'] as const
  const pays = [{}, { dayRate: 180, payBasis: 'day' }, { dayRate: 180, payBasis: 'day' }, { dayRate: 200, payBasis: 'day' }, { hourlyRate: 25, payBasis: 'hourly' }, { dayRate: 0, payBasis: 'day' }]
  const seen = { ok: 0, noRate: 0, rowPaid: 0, noDate: 0 }
  for (let round = 0; round < 600; round += 1) {
    const rowIds = next() < 0.3 ? ids : ids.slice(0, 2)
    const stored = rowIds.map((id): Row => ({
      id, email: one(['ada@x.com', ' Ada@X.com ']), firstName: 'Ada', lastName: 'Booked', isActive: true,
      qualifications: one([[], [{ id: 'q1', name: 'CSCS' }], [{ id: 'q1', name: '' }], [{ id: 'q1', name: 'CSCS' }, { id: 'q2', name: 'IPAF' }]]),
      qualificationExpiryDates: one([{}, { q1: null }, { q1: Date.UTC(2027, 1, 1) }, { q1: 'soon', q2: Date.UTC(2028, 1, 1) }]),
      qualificationCertificateURLs: one([{}, { q1: '' }, { q1: `https://f/${id}.pdf` }]),
      ...maybe({ updatedAt: Date.UTC(2026, 1 + Math.floor(next() * 3), 1) }),
      ...one(pays),
    }))
    const person = { ...sheet.roster[0], dayRate: undefined, hourlyRate: undefined, payBasis: undefined, ...(next() < 0.4 ? one(pays) : {}) }
    const template = Object.values(sheet.rateHistory.byUserId).flat()[0]
    const history = next() < 0.5 ? [] : [{ ...template, id: 'h', userId: one(['', 'u1']), operativeId: one(rowIds) as string, dayRate: 260, effectiveAt: new Date(one(['2026-01-01T00:00:00Z', '2026-09-22T23:00:00Z'])) }]
    const plan = rules.duplicateOperativeRowsTidyPlan({
      organizationId: 'org', timeZone: 'Europe/London',
      rows: stored.map((row) => ({ id: row.id, data: row })), users: [{ id: 'u1', data: person as never }],
    })
    if (!plan.ok) {
      assert.equal(plan.reason, 'noRate')
      seen.noRate += 1
      continue
    }
    seen.ok += 1
    if (stored.some((row) => !row.updatedAt)) seen.noDate += 1
    // As the app reads them: the web reader over the stored rows, in any order.
    const loaded = (rows: Row[]) => {
      const list = rows.flatMap(({ id, ...data }) => { const parsed = parseOperative(id, data, 'org'); return parsed.ok ? [parsed.value] : [] })
      return next() < 0.5 ? list : list.reverse()
    }
    const filed = [...rowIds, 'u1']
    const lines = (operatives: Operative[]) => {
      const result = collectTimesheetPayroll({
        user: person as never,
        bookings: sheet.allBookings.filter((booking) => booking.operativeId === 'u1' || booking.operativeId === 'op1').map((booking, index) => ({ ...booking, operativeId: filed[index % filed.length] })),
        managerSiteBookings: sheet.allManagerBookings, operatives, projects: sheet.projects, smallWorks: sheet.smallWorks,
        periodStart: new Date('2026-09-15T23:00:00Z'), periodEnd: new Date('2026-09-30T23:00:00Z'),
        payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: sheet.policyState, timeZone: 'Europe/London', history: { byUserId: { u1: history }, byOperativeId: {} }, aliasUserIds: ['u1'],
      })
      return result.lineItems.map((line) => [line.id, line.amount, line.dayRate ?? null, line.hourlyRate ?? null, line.payrollBasis ?? null, line.paidHours])
    }
    const before = lines(loaded(stored))
    assert.ok(before.length > 5)
    const after = afterTidy(stored, plan)
    assert.equal(rules.timesheetLinkedOperative(person as never, loaded(after) as never)?.id, plan.keepRowId, `round ${round}`)
    assert.deepEqual(lines(loaded(after)), before, `round ${round}`)
    if (!(person as { payBasis?: string }).payBasis && !history.length && before.some((line) => Number(line[1]) > 0)) seen.rowPaid += 1
  }
  assert.ok(seen.ok > 100 && seen.noRate > 50 && seen.rowPaid > 10 && seen.noDate > 50, JSON.stringify(seen))
})

test('weekly report: every figure, pay row, warning and leave row is the same', () => {
  const zone = rules.organizationTimeZone('GB')
  setActiveOrganizationTimeZone(zone)
  const build = (operatives: Operative[], bookings = report.bookings) =>
    buildWeeklyReportData({
      organizationName: 'Raccord & Sons (UK)', companyLogoURL: 'https://x/logo.png', period: { ...report.PERIOD, label: 'x' },
      bookings, managerSiteBookings: report.managerSiteBookings, subcontractorBookings: report.subcontractorBookings,
      subcontractors: report.subcontractors, operatives, users: report.users, projects: report.allProjects, smallWorks: report.smallWorks,
      holidays: [...report.holidays, { ...report.holidays[0], id: 'l-op1', userId: '', operativeId: 'op1' }, { ...report.holidays[0], id: 'l-op2', userId: '', operativeId: 'OP2' }],
      orgDetails: report.orgDetails('GB'), history: report.history, userIdAliases: report.userIdAliases,
      bankHolidayDayKeys: report.bankHolidayDayKeys, formerPeople: report.formerPeople, viewer: report.admin as never,
    })
  const plain = (value: object) => JSON.parse(JSON.stringify({ ...value, generatedAt: null }))
  const before = plain(build(report.operatives))
  assert.ok(JSON.stringify(before).length > 5000 && JSON.stringify(before).includes('Ada Booked'))
  assert.deepEqual(plain(build(afterTidy(report.operatives, adaPlan()))), before)
})

test('Daily Overview: a person booked and on leave under both rows and the account reads the same', () => {
  const samples = JSON.parse(readFileSync(new URL('../canonical/daily-overview-day-samples.json', import.meta.url), 'utf8')) as Array<{ name: string; input: rules.DailyOverviewDayInput }>
  let compared = 0
  for (const { name, input } of samples) {
    const operatives = [...(input.operatives as unknown as Row[]), { ...(input.operatives as unknown as Row[])[0], id: 'OP-SAM-2', linkedUserId: null, qualifications: [{ id: 'q1', name: 'CSCS' }] }]
    // One booking for each of Sam's ids, over what the sample already has.
    const dated = (input.bookings as unknown as Row[])[0]
    const bookings = [
      ...(input.bookings as unknown as Row[]),
      ...['OP-SAM', 'OP-SAM-2', 'u-op4'].map((operativeId, index) => ({ ...dated, id: `K${index}`, date: `${input.dayKey}T12:00:00.000Z`, operativeId })),
    ]
    const holidays = [...(input.holidays as unknown as Row[]), { ...(input.holidays as unknown as Row[])[0], id: 'K-L', userId: '', operativeId: 'OP-SAM-2' }]
    const plan = planOf({ rows: operatives.filter((row) => row.id.startsWith('OP-SAM')), users: (input.users as unknown as Row[]).map((user) => ({ ...user, organizationId: 'org', passwordSet: true })) })
    assert.deepEqual([plan.keepRowId, plan.retire.map((row) => row.id)], ['OP-SAM-2', ['OP-SAM']])
    const day = (rows: Row[]) => rules.dailyOverviewDay({ ...input, bookings, holidays, operatives: rows } as never)
    const before = day(operatives)
    assert.deepEqual(day(afterTidy(operatives, plan)), before, name)
    if (JSON.stringify(before).includes('K1')) compared += 1
  }
  assert.ok(compared > 5)
})

test('a row compares as stored: field order and Timestamp objects never look like a change', () => {
  const at = (ms: number) => ({ toMillis: () => ms })
  assert.equal(operativeRowFingerprint({ a: 1, when: at(5), map: { x: 1, y: [at(2)] } }), operativeRowFingerprint({ map: { y: [at(2)], x: 1 }, when: at(5), a: 1 }))
  assert.notEqual(operativeRowFingerprint({ a: 1, when: at(5) }), operativeRowFingerprint({ a: 1, when: at(6) }))
  // A stored document reference holds the whole app, which points back at itself: compared by its path.
  const app: Record<string, unknown> = {}
  app.self = app
  const reference = (path: string) => ({ company: { firestore: { app, toJSON: () => app }, path } })
  assert.equal(operativeRowFingerprint(reference('organizations/a')), operativeRowFingerprint(reference('organizations/a')))
  assert.notEqual(operativeRowFingerprint(reference('organizations/a')), operativeRowFingerprint(reference('organizations/b')))
  // Only the path is kept, nothing of the app inside the reference.
  assert.equal(operativeRowFingerprint(reference('organizations/a')), JSON.stringify([['company', { ref: 'organizations/a' }]]))
  assert.equal(typeof operativeRowFingerprint(app), 'string')
  assert.notEqual(operativeRowFingerprint({ skills: ['a', 'b'] }), operativeRowFingerprint({ skills: ['b', 'a'] }))
})

test('the save is one transaction that re-reads the rows and never sends pay', () => {
  const source = readFileSync(new URL('./tidyDuplicateOperativeRows.ts', import.meta.url), 'utf8')
  assert.match(source, /runTransaction\(db/)
  assert.match(source, /operativeRowFingerprint\(data\) !== question\.fingerprints\[id\]/)
  // The person's own rate is read again inside the save, so a rate removed meanwhile refuses it.
  assert.match(source, /usersWithPay\(input\.organizationId[\s\S]*?tx\.get\(payProfileRef/)
  assert.doesNotMatch(source, /tx\.delete|deleteDoc|dayRate|hourlyRate|payBasis/)
})
