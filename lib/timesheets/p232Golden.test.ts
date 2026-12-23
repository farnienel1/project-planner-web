/**
 * P232 (rulebook 1.136.0): golden tests of web's timesheet collector, period change fold and signed snapshot. The file
 * `p232Golden.json` was recorded from web's code BEFORE the move into `lib/canonical` and must never change because of
 * the move. Regenerate only for a deliberate behaviour change: `P232_GOLDEN_WRITE=1 npx tsx --test lib/timesheets/p232Golden.test.ts`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { draftSignedBookingRecord, periodBookingChanges, type BookingChangeCatalogue } from './timesheetBookingChanges.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'
import {
  allBookings,
  allManagerBookings,
  baseDraft,
  baseOperatives,
  booking,
  collectorScenarios,
  lineManager,
  policyState,
  projects,
  rateHistory,
  roster,
  smallWorks,
  subjectWithManager,
  user,
} from './p232Golden.fixtures.ts'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { timesheetEntryFingerprint } from '../canonical/index.ts'

const GOLDEN = new URL('./p232Golden.json', import.meta.url)

function plain(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, function replacer(this: Record<string, unknown>, key: string, raw: unknown) {
      const held = this[key]
      if (held instanceof Date) return { $date: Number.isNaN(held.getTime()) ? 'invalid' : held.toISOString() }
      if (raw === undefined) return { $undefined: true }
      return raw
    })
  )
}

const P_START = new Date('2026-09-15T23:00:00Z')
const P_END = new Date('2026-09-30T23:00:00Z')

function catalogue(partial: Partial<BookingChangeCatalogue> = {}): BookingChangeCatalogue {
  return {
    bookings: allBookings,
    managerSiteBookings: allManagerBookings,
    operatives: baseOperatives,
    projects,
    smallWorks,
    payrollPolicy: DEFAULT_PAYROLL_POLICY,
    payrollPolicyState: policyState,
    timeZone: 'Europe/London',
    history: rateHistory,
    users: roster,
    liveLoaded: true,
    ...partial,
  }
}

function liveLines(bookings = allBookings) {
  return collectTimesheetPayroll({
    user: subjectWithManager,
    bookings,
    managerSiteBookings: allManagerBookings,
    operatives: baseOperatives,
    projects,
    smallWorks,
    periodStart: P_START,
    periodEnd: P_END,
    payrollPolicy: DEFAULT_PAYROLL_POLICY,
    payrollPolicyState: policyState,
    timeZone: 'Europe/London',
    history: rateHistory,
    aliasUserIds: ['u1', 'U-ALIAS'],
  }).lineItems
}

const OP_SIGNED = new Date('2026-10-01T09:00:00Z')
const MGR_SIGNED = new Date('2026-10-02T09:00:00Z')

function signedDraft(partial: Partial<TimesheetDraft> = {}): TimesheetDraft {
  const lines = liveLines()
  return baseDraft({
    operativeSignedAt: OP_SIGNED,
    operativeSignedByName: 'Ada Booked',
    operativeSignedBookings: draftSignedBookingRecord({ lines, bookings: allBookings, managerSiteBookings: allManagerBookings, timeZone: 'Europe/London' }),
    operativeSignedBookingsSignedAt: OP_SIGNED,
    operativeSignedBookingsAt: OP_SIGNED,
    ...partial,
  })
}

function changeScenarios(): Array<{ name: string; value: unknown }> {
  const period = { start: P_START, end: P_END }
  const moved = allBookings.map((row) => (row.id === 'b-ot' ? { ...row, workEndTime: '19:00', updatedAt: new Date('2026-10-01T12:00:00Z') } : row))
  const added = [...allBookings, booking('b-new', '2026-09-30T06:00:00Z', { createdAt: new Date('2026-10-01T12:00:00Z'), updatedAt: new Date('2026-10-01T12:00:00Z') })]
  const removed = allBookings.filter((row) => row.id !== 'b-full')
  const unsigned = baseDraft()
  const out: Array<{ name: string; value: unknown }> = []
  out.push({ name: 'unsigned', value: periodBookingChanges(catalogue(), subjectWithManager, unsigned, period) })
  out.push({ name: 'signed-unchanged', value: periodBookingChanges(catalogue(), subjectWithManager, signedDraft(), period) })
  out.push({ name: 'signed-booking-moved', value: periodBookingChanges(catalogue({ bookings: moved }), subjectWithManager, signedDraft(), period) })
  out.push({ name: 'signed-booking-added', value: periodBookingChanges(catalogue({ bookings: added }), subjectWithManager, signedDraft(), period) })
  out.push({ name: 'signed-booking-removed', value: periodBookingChanges(catalogue({ bookings: removed }), subjectWithManager, signedDraft(), period) })
  out.push({ name: 'not-loaded', value: periodBookingChanges(catalogue({ liveLoaded: false }), subjectWithManager, signedDraft(), period) })
  out.push({
    name: 'not-covered',
    value: periodBookingChanges(catalogue({ coversPeriod: () => false }), subjectWithManager, signedDraft({ managerSignedAt: MGR_SIGNED, managerSignedByName: 'Pat Lee' }), period),
  })
  out.push({
    name: 'counter-signed-pay-loaded',
    value: periodBookingChanges(catalogue(), subjectWithManager, signedDraft({ managerSignedAt: MGR_SIGNED, managerSignedByName: 'Pat Lee' }), period, { payLoaded: true }),
  })
  const raised = {
    ...rateHistory,
    byUserId: {
      ...rateHistory.byUserId,
      u1: [
        ...rateHistory.byUserId.u1,
        { id: 'h9', userId: 'u1', operativeId: 'op1', dayRate: 275, effectiveAt: new Date('2026-09-15T23:00:00Z'), createdAt: new Date('2026-10-02T12:00:00Z') },
      ],
    },
  }
  out.push({
    name: 'pay-changed-before-counter-sign',
    value: periodBookingChanges(catalogue({ history: raised }), subjectWithManager, signedDraft(), period, { payLoaded: true }),
  })
  out.push({
    name: 'pay-changed-after-counter-sign',
    value: periodBookingChanges(
      catalogue({ history: raised }),
      subjectWithManager,
      applyWeeklyReportOverride({
        user: subjectWithManager,
        users: roster,
        viewer: lineManager,
        weekStart: P_START,
        weekEnd: P_END,
        bookings: allBookings,
        managerSiteBookings: allManagerBookings,
        operatives: baseOperatives,
        projects,
        smallWorks,
        history: rateHistory,
        payrollPolicy: DEFAULT_PAYROLL_POLICY,
        payrollPolicyState: policyState,
        timeZone: 'Europe/London',
        aliasUserIds: ['u1', 'U-ALIAS'],
        draft: signedDraft({ managerSignedAt: MGR_SIGNED, managerSignedByName: 'Pat Lee' }),
      }),
      period,
      { payLoaded: true }
    ),
  })
  out.push({
    name: 'pay-marker-not-loaded',
    value: periodBookingChanges(
      catalogue({ liveLoaded: false }),
      subjectWithManager,
      signedDraft({
        payChangeMarker: { forSignedAtMs: OP_SIGNED.getTime(), forManagerSignedAtMs: 0, waitingFor: 'person', dayKeys: ['2026-09-17'], source: 'payRate', sourceId: 'h2' },
      }),
      period
    ),
  })
  out.push({
    name: 'late-extra-waiting',
    value: periodBookingChanges(
      catalogue(),
      subjectWithManager,
      signedDraft({
        managerSignedAt: MGR_SIGNED,
        managerSignedByName: 'Pat Lee',
        lateExtras: [{ kind: 'expense', id: 'late1', title: 'Taxi', details: '', jobNumber: 'J-1', date: new Date('2026-09-20T00:00:00Z'), amount: 20, managerDecision: 'pending' }],
      }),
      period
    ),
  })
  return out
}

function snapshotScenarios(): Array<{ name: string; value: unknown }> {
  const lines = liveLines()
  const base = {
    user: subjectWithManager,
    users: roster,
    viewer: lineManager,
    weekStart: P_START,
    weekEnd: P_END,
    bookings: allBookings,
    managerSiteBookings: allManagerBookings,
    operatives: baseOperatives,
    projects,
    smallWorks,
    history: rateHistory,
    payrollPolicy: DEFAULT_PAYROLL_POLICY,
    payrollPolicyState: policyState,
    timeZone: 'Europe/London',
    aliasUserIds: ['u1', 'U-ALIAS'],
  }
  const reviews = {
    'op-b-full-normal': { decision: 'approved' as const },
    'op-b-sat-normal': { decision: 'declined' as const },
    'op-b-am-normal': { decision: 'edited' as const, revisedAmount: 80 },
    'mgr-m-office-normal': { decision: 'edited' as const, revisedAmount: 55.5 },
  }
  const ot = lines.find((line) => line.id === 'op-b-ot-normal')
  const editHours = ot
    ? {
        'op-b-ot-normal': {
          decision: 'edited' as const,
          revisedAmount: 400,
          revisedStandardHours: 8,
          revisedOvertimeHours: 4,
          revisedOvertimeClockHours: 2,
          revisedOvertimeMultiplier: 2,
          revisedStandardAmount: 200,
          revisedOvertimeAmount: 200,
          reviewedBookingFingerprint: ot.bookingFingerprint,
        },
      }
    : {}
  const signed = signedDraft({ managerSignedAt: MGR_SIGNED, managerSignedByName: 'Pat Lee', managerSignedByUserId: 'mgr1', payrollLineReviews: { ...reviews, ...editHours } })
  const out: Array<{ name: string; value: unknown }> = []
  const first = applyWeeklyReportOverride({ ...base, draft: signed })
  out.push({ name: 'first-sign-off', value: first.weeklyReportOverride })
  out.push({ name: 'not-approved-unchanged', value: applyWeeklyReportOverride({ ...base, draft: signedDraft() }).weeklyReportOverride ?? 'none' })
  out.push({
    name: 'not-approved-clears',
    value: applyWeeklyReportOverride({ ...base, draft: { ...signedDraft(), weeklyReportOverride: first.weeklyReportOverride } }).weeklyReportOverride ?? 'cleared',
  })
  // A later save: reviews changed after signing (re-applied to the signed lines), money rows kept.
  const later = {
    ...first,
    payrollLineReviews: { ...first.payrollLineReviews, 'op-b-pm-normal': { decision: 'declined' as const }, 'op-b-am-normal': { decision: 'edited' as const, revisedAmount: 70 } },
    expenseEntries: first.expenseEntries.map((entry) => (entry.id === 'e1' ? { ...entry, managerDecision: 'declined' as const } : entry)),
  }
  out.push({ name: 'later-save-reapply', value: applyWeeklyReportOverride({ ...base, draft: later }).weeklyReportOverride })
  out.push({ name: 'later-save-refresh-money', value: applyWeeklyReportOverride({ ...base, draft: later, signing: { action: 'counterSign', bookingsReopened: false } }).weeklyReportOverride })
  out.push({ name: 'rebuild', value: applyWeeklyReportOverride({ ...base, draft: later, signing: { action: 'counterSign', bookingsReopened: true } }).weeklyReportOverride })
  // A snapshot frozen with no labour lines is repaired from the live bookings.
  const empty = { ...first, weeklyReportOverride: { ...first.weeklyReportOverride!, lines: [], approvedAt: new Date('2026-10-03T09:00:00Z') } }
  out.push({ name: 'empty-snapshot-repair', value: applyWeeklyReportOverride({ ...base, draft: empty }).weeklyReportOverride })
  out.push({ name: 'exported-unchanged', value: applyWeeklyReportOverride({ ...base, draft: { ...later, exportedAt: new Date('2026-10-04T09:00:00Z') } }).weeklyReportOverride })
  const late = {
    ...first,
    lateExtras: [
      {
        kind: 'expense' as const,
        id: 'late1',
        title: 'Taxi',
        details: '',
        jobNumber: 'J-1',
        date: new Date('2026-09-20T00:00:00Z'),
        amount: 20,
        managerDecision: 'approved' as const,
        reviewFingerprint: timesheetEntryFingerprint({ id: 'late1', title: 'Taxi', details: '', jobNumber: 'J-1', date: new Date('2026-09-20T00:00:00Z'), amount: 20 }, 'expense'),
      },
    ],
    extraEntryReviews: {},
  }
  out.push({ name: 'late-extra-approved-preview', value: applyWeeklyReportOverride({ ...base, draft: late }).weeklyReportOverride })
  // Self-signed admin: their own signature completes the sheet.
  const admin = user({ id: 'u1', role: 'admin', isSuperAdmin: true, formerUserIds: ['u-former'], permissions: { ...user({ id: 'x' }).permissions, adminAccess: true, operativeMode: false } })
  out.push({
    name: 'self-signed-super-admin',
    value: applyWeeklyReportOverride({ ...base, user: admin, users: [admin], viewer: null, draft: signedDraft() }).weeklyReportOverride,
  })
  return out
}

function record(): Record<string, unknown> {
  const collector: Record<string, unknown> = {}
  for (const scenario of collectorScenarios()) {
    collector[scenario.name] = collectTimesheetPayroll(scenario.input as Parameters<typeof collectTimesheetPayroll>[0])
  }
  const changes: Record<string, unknown> = {}
  for (const scenario of changeScenarios()) changes[scenario.name] = scenario.value
  const snapshots: Record<string, unknown> = {}
  for (const scenario of snapshotScenarios()) snapshots[scenario.name] = scenario.value
  return plain({ collector, changes, snapshots }) as Record<string, unknown>
}

test('P232 golden: web collector, change fold and snapshot are unchanged by the move into the rulebook', () => {
  const now = record()
  if (process.env.P232_GOLDEN_WRITE === '1') {
    writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n')
    return
  }
  const golden = JSON.parse(readFileSync(GOLDEN, 'utf8'))
  for (const section of Object.keys(golden)) {
    for (const name of Object.keys(golden[section])) {
      assert.deepEqual((now[section] as Record<string, unknown>)[name], golden[section][name], `${section}/${name}`)
    }
  }
  assert.deepEqual(Object.keys(now), Object.keys(golden))
})
