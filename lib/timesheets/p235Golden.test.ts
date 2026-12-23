/**
 * P235 (rulebook 1.142.0): golden tests of web's timesheet export and timesheet PDF. `p235Golden.json` was recorded from
 * web's code BEFORE the rules moved into `lib/canonical` (`timesheetExport`, `timesheetDocument`) and must never change
 * because of the move: the invoice rows, totals, notes, the whole PDF and print page (sha256, and every text the PDF
 * draws), file names, skip reasons, the message after an export and the email each pay run sends. Regenerate only for a
 * deliberate behaviour change: `P235_GOLDEN_WRITE=1 npx tsx --test lib/timesheets/p235Golden.test.ts`.
 *
 * What the export stamp writes and answers is held by `p234Golden.test.ts` ("export: …"), also recorded before the move.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { timesheetEntryFingerprint, weekdayPaidHours, type TimesheetVersion } from '../canonical/index.ts'
import { DEFAULT_PAYROLL_POLICY, orgPayrollPolicyForDay } from '../settings/organizationSettings.ts'
import { exportSkipReason, exportSkipSummaryLines, type ExportSkipReason } from './exportSkipReasons.ts'
import { exportedPdfPayRefusal } from './exportPayGate.ts'
import { timesheetExportRecipientCheck } from './exportEmailRecipients.ts'
import { buildTimesheetInvoiceHtml } from './invoiceGenerator.ts'
import { buildTimesheetInvoicePdf, timesheetInvoicePdfFileName } from './invoicePdf.ts'
import { allBookings, allManagerBookings, baseDraft, baseOperatives, collectorScenarios, hourlyHistory, lineManager, policyState, projects, rateHistory, roster, smallWorks, subjectWithManager } from './p232Golden.fixtures.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'
import { invoiceLinesForTimesheet, invoiceLinesTotal, invoiceRateChangeNotes, paymentRunDateStamp, signatureNotes, timesheetExportFileName } from './timesheetExport.ts'
import { exportedPdfIsRebuilt, exportRebuiltPdfNote, exportSummaryMessage } from './timesheetExportRun.ts'
import { collectTimesheetPayroll, type CollectTimesheetPayrollInput, type TimesheetPayrollLineItem, type TimesheetPayrollSummary } from './timesheetPayrollCollector.ts'
import { timesheetRevisionCopy } from './timesheetRevisionCopy.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import { exportEmailPayloads } from './p235Golden.payloads.ts'

const GOLDEN = new URL('./p235Golden.json', import.meta.url)
const WRITE = process.env.P235_GOLDEN_WRITE === '1'
const golden: Record<string, unknown> = WRITE ? {} : JSON.parse(readFileSync(GOLDEN, 'utf8'))
const recorded: Record<string, unknown> = {}
const checked = new Set<string>()

after(() => {
  if (WRITE) writeFileSync(GOLDEN, `{\n${Object.entries(recorded).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')}\n}\n`)
})
function keep(name: string, value: unknown) {
  const held = JSON.parse(JSON.stringify(value ?? null)) as unknown
  checked.add(name)
  if (WRITE) recorded[name] = held
  else assert.deepEqual(held, golden[name], name)
}
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')

const START = new Date('2026-09-15T23:00:00Z')
const END = new Date('2026-09-30T22:59:59Z')
const GENERATED = new Date('2026-10-05T08:07:00Z')
const LONDON = 'Europe/London'

/** Every text the PDF draws, in order. */
function pdfTexts(bytes: Uint8Array): string[] {
  return [...Buffer.from(bytes).toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) => match[1])
}

type Doc = {
  name: string
  payroll: TimesheetPayrollSummary
  draft: TimesheetDraft
  mode: 'raw' | 'export'
  timeZone?: string
  currency?: string
  notes?: string[]
  days?: string[] | null
  invoiceNumber?: string
  revisionNote?: string
  vatNumber?: string
  utrNumber?: string
  noPolicy?: boolean
}

function documentOf(doc: Doc) {
  const timeZone = doc.timeZone ?? LONDON
  const currencyCode = doc.currency ?? 'GBP'
  const policyOn = (date: Date) => orgPayrollPolicyForDay(date, DEFAULT_PAYROLL_POLICY, null, null, timeZone, null, policyState)
  const lines = invoiceLinesForTimesheet({
    payroll: doc.payroll,
    draft: doc.draft,
    timeZone,
    extrasMode: doc.mode,
    standardDayHours: weekdayPaidHours(DEFAULT_PAYROLL_POLICY),
    ...(doc.noPolicy ? {} : { standardDayHoursOn: (date: Date) => weekdayPaidHours(policyOn(date)), dayPolicyOn: policyOn }),
    currencyCode,
    timesheetDays: doc.days ?? null,
  })
  const amount = invoiceLinesTotal(lines)
  const shared = {
    organizationName: 'Raccord & Sons (UK)',
    subject: { id: 'u1', name: 'Ada "Sam" O’Booked', payBasis: 'day', dayRate: 200 } as never,
    weekStart: START,
    weekEnd: END,
    amount,
    lines,
    timeZone,
    generatedAt: GENERATED,
    currencyCode,
    vatNumber: doc.vatNumber,
    utrNumber: doc.utrNumber,
    invoiceNumber: doc.invoiceNumber,
    revisionNote: doc.revisionNote,
    notes: doc.notes ?? signatureNotes(doc.draft, timeZone),
  }
  const pdf = buildTimesheetInvoicePdf({
    ...shared,
    ...(doc.mode === 'export' ? { documentTitle: 'Timesheet', periodMetaLabel: 'PAYMENT RUN', totalLabel: 'Total timesheet amount', emptyStateMessage: 'No work entries were found for this timesheet period.' } : {}),
  })
  const html = buildTimesheetInvoiceHtml({ ...shared, totalHours: 41.25, totalDays: 5.15625, standardDayHours: 8 })
  return { lines, amount, pdf: sha(pdf), html: sha(html), texts: pdfTexts(pdf) }
}

const collect = (input: Record<string, unknown>) => collectTimesheetPayroll(input as unknown as CollectTimesheetPayrollInput)
const OP_SIGNED = new Date('2026-10-01T09:00:00Z')
const MGR_SIGNED = new Date('2026-10-02T23:30:00Z')
const signedBase = baseDraft({
  operativeSignedAt: OP_SIGNED,
  operativeSignedByName: 'Ada Booked',
  managerSignedAt: MGR_SIGNED,
  managerSignedByName: 'Pat Lee',
  managerSignedByUserId: 'mgr1',
  payrollLineReviews: {
    'op-b-full-normal': { decision: 'approved' },
    'op-b-sat-normal': { decision: 'declined' },
    'op-b-am-normal': { decision: 'edited', revisedAmount: 80 },
    'mgr-m-office-normal': { decision: 'edited', revisedAmount: 55.5 },
  },
})
const liveInput = {
  user: subjectWithManager, bookings: allBookings, managerSiteBookings: allManagerBookings, operatives: baseOperatives, projects, smallWorks,
  periodStart: START, periodEnd: END, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState, timeZone: LONDON, history: rateHistory, aliasUserIds: ['u1', 'U-ALIAS'],
}
const live = collect(liveInput)
const signedCopy = (draft: TimesheetDraft) =>
  applyWeeklyReportOverride({
    user: subjectWithManager, users: roster, viewer: lineManager, weekStart: START, weekEnd: END, bookings: allBookings, managerSiteBookings: allManagerBookings,
    operatives: baseOperatives, projects, smallWorks, history: rateHistory, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState, timeZone: LONDON,
    aliasUserIds: ['u1', 'U-ALIAS'], draft,
  })
const signed = signedCopy(signedBase)
const lateRow = { kind: 'expense' as const, id: 'late1', title: 'Taxi', details: 'To site', jobNumber: 'J-1', date: new Date('2026-09-20T00:00:00Z'), amount: 20 }
const withLate = (draft: TimesheetDraft, decision: 'approved' | 'declined'): TimesheetDraft => ({
    ...draft,
    lateExtras: [{ ...lateRow, managerDecision: decision, reviewFingerprint: timesheetEntryFingerprint(lateRow, 'expense') }] as never,
    extraEntryReviews: { late1: { decision, revisedAmount: null, reviewedAmount: 20, reviewedByUserId: 'mgr1', reviewedAtMs: 1, lateExtra: true, reviewedFingerprint: timesheetEntryFingerprint(lateRow, 'expense') } } as never,
  })
const lateDraft = (decision: 'approved' | 'declined') => signedCopy(withLate(signed, decision))

const line = (partial: Partial<TimesheetPayrollLineItem>): TimesheetPayrollLineItem => ({
  id: 'op-x', date: new Date('2026-09-19T00:00:00Z'), dayKey: '2026-09-19', jobNumber: 'J-1', projectName: 'Site One', details: '07:30–14:00', paidHours: 8, payrollBasis: 'dayRate',
  dayRate: 225, standardDayHours: 8.5, amount: 211.76, isPayeDay: false, isOvertimeLine: false, hasRate: true, bookingId: 'op-x', ...partial,
})
const summary = (lineItems: TimesheetPayrollLineItem[]): TimesheetPayrollSummary => ({ totalHours: 0, overtimeHours: 0, shiftCount: 1, baseAmount: 0, overtimeAmount: 0, workAmount: 0, lineItems })
const breakLines = [
  line({ id: 'op-a', bookingId: 'op-a' }),
  line({ id: 'op-b', bookingId: 'op-b', details: 'FULL DAY', paidHours: 0, amount: 0 }),
  line({ id: 'op-b-ot', bookingId: 'op-b', details: '07:30–14:00 · OT 6.5h × 2 − 0.5h break = 12.5h', paidHours: 6.25, otMultiplier: 2, otClockHours: 6.5, otBreakHours: 0.5, dayRate: 450, otBaseRate: 225, amount: 330.88, isOvertimeLine: true }),
  line({ id: 'op-c-ot', bookingId: 'op-c', details: '16:00–22:00', paidHours: 6, otMultiplier: 1.5, otClockHours: 6, dayRate: 337.5, otBaseRate: 225, amount: 238.24, isOvertimeLine: true }),
  line({ id: 'op-d-ot', bookingId: 'op-d', details: '16:00–18:00 · OT 2h × 1.25 − 0.25h break = 2.25h', payrollBasis: 'hourly', hourlyRate: 31.25, otMultiplier: 1.25, otClockHours: 2, otBreakHours: 0.25, paidHours: 1.8, amount: 56.25, isOvertimeLine: true }),
  line({ id: 'op-e', bookingId: 'op-e', hasRate: false, dayRate: 0, amount: 12, details: 'PM', projectName: '', jobNumber: '' }),
  line({ id: 'op-f', bookingId: 'op-f', isPayeDay: true, amount: 0 }),
  line({ id: 'op-g', bookingId: 'op-g', details: 'FULL DAY · no break', projectName: 'A very long project name that has to wrap because it is longer than the space there is before the amount column zł', amount: 1234.5 }),
]
const storedLine = (partial: Record<string, unknown>) => ({ id: 's1', date: new Date('2026-09-17T00:00:00Z'), jobNumber: 'J-1', projectName: 'Site One', locationKind: 'project', details: '07:00–16:00', paidHours: 8.5, days: 1, amount: 225, payBasis: 'day', isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved', ...partial })
const oldSigned = baseDraft({
  ...signedBase,
  weeklyReportOverride: {
    approvedAt: MGR_SIGNED, approvedByUserId: 'mgr1', approvedByName: 'Pat Lee', selfSigned: false,
    lines: [
      storedLine({}),
      storedLine({ id: 's2', details: 'FULL DAY', days: 0, paidHours: 0, amount: 100 }),
      storedLine({ id: 's3', details: '16:00–19:00 · OT 6.5h × 2 − 0.5h break = 12.5h', isOvertime: true, paidHours: 6.25, days: 0.73, amount: 330.88, otMultiplier: 2 }),
      storedLine({ id: 's4', details: '16:00–22:00', isOvertime: true, paidHours: 6, days: 0.71, amount: 238.24, otMultiplier: 1.5, otBaseDayRate: 225, otDayRateHours: 8.5 }),
      storedLine({ id: 's5', details: '16:00–22:00', isOvertime: true, paidHours: 6, days: 0.71, amount: 200, otMultiplier: 1.5, otBaseDayRate: 225, otDayRateHours: 8.5, decision: 'edited' }),
      storedLine({ id: 's6', decision: 'declined' }),
      storedLine({ id: 's7', isPayeDay: true }),
      storedLine({ id: 's8', isLeave: true }),
      storedLine({ id: 's9', payBasis: 'hourly', paidHours: 3, days: 0, amount: 75, jobNumber: '', projectName: '' }),
      storedLine({ id: 's10', payBasis: 'hourly', isOvertime: true, otMultiplier: 2, details: '14:00–16:00 · OT 2h × 2 − 0.5h break = 3.5h', paidHours: 1.75, days: 0, amount: 87.5 }),
    ] as never,
    priceWork: [{ id: 'p1', title: 'Fit out', details: 'Level 2', jobNumber: '', date: new Date('2026-09-16T00:00:00Z'), amount: 150, decision: 'approved' }, { id: 'p2', title: 'No', details: '', jobNumber: 'J', date: START, amount: 5, decision: 'declined' }] as never,
    expenses: [{ id: 'e1', title: 'Parking', details: 'Parking', jobNumber: 'J-1', date: new Date('2026-09-17T00:00:00Z'), amount: 12.5, decision: 'approved' }] as never,
  },
})
const many = summary(Array.from({ length: 90 }, (_, index) => line({ id: `op-n${index}`, bookingId: `op-n${index}`, date: new Date(Date.UTC(2026, index % 12, 1 + (index % 28))), dayKey: '', details: `07:${String(index % 60).padStart(2, '0')}–14:00` })))

const documents: Doc[] = [
  { name: 'unsigned, the person’s own document', payroll: live, draft: baseDraft(), mode: 'raw' },
  { name: 'unsigned, decided', payroll: live, draft: baseDraft(), mode: 'export' },
  { name: 'signed, no signed copy yet', payroll: live, draft: signedBase, mode: 'export' },
  { name: 'signed copy', payroll: live, draft: signed, mode: 'export', vatNumber: 'GB 123', utrNumber: '4567' },
  { name: 'signed copy, no live lines', payroll: summary([]), draft: signed, mode: 'export', utrNumber: '4567' },
  { name: 'signed copy, no working hours passed', payroll: live, draft: signed, mode: 'export', noPolicy: true },
  { name: 'late extra approved', payroll: live, draft: lateDraft('approved'), mode: 'export' },
  { name: 'late extra declined', payroll: live, draft: lateDraft('declined'), mode: 'export' },
  { name: 'late extra approved, no signed copy yet', payroll: live, draft: withLate(signedBase, 'approved'), mode: 'export' },
  { name: 'revision', payroll: live, draft: { ...signed, revision: 1 } as TimesheetDraft, mode: 'export', invoiceNumber: 'TS-1789513200-U1-REV1', revisionNote: 'REV 1 · +£44.12 from the previous version' },
  { name: 'rebuilt from an old export', payroll: live, draft: signedBase, mode: 'export', notes: [...signatureNotes(signedBase, LONDON), exportRebuiltPdfNote('5 Oct 2026, 09:07')] },
  { name: 'an old signed copy: declined, edited, PAYE, leave and break lines', payroll: summary([]), draft: oldSigned, mode: 'export' },
  { name: 'an old signed copy, no working hours', payroll: summary([]), draft: oldSigned, mode: 'export', noPolicy: true },
  { name: 'live breaks, no rate, PAYE, slots', payroll: summary(breakLines), draft: baseDraft({ expenseEntries: [], priceWorkEntries: [] }), mode: 'raw' },
  { name: 'live breaks in zloty', payroll: summary(breakLines), draft: baseDraft(), mode: 'export', currency: 'PLN', revisionNote: 'REV 1 · +zł 44.12 from the previous version', notes: ['Rate updated to zł 260.00/day from Wed 16 Sept.'] },
  { name: 'live breaks, no working hours', payroll: summary(breakLines), draft: baseDraft(), mode: 'export', currency: 'EUR', noPolicy: true },
  { name: 'New York', payroll: live, draft: signed, mode: 'export', timeZone: 'America/New_York', currency: 'USD' },
  { name: 'only two self-employed days', payroll: live, draft: baseDraft(), mode: 'raw', days: ['2026-09-17', '2026-09-18'] },
  { name: 'nothing', payroll: summary([]), draft: baseDraft({ expenseEntries: [], priceWorkEntries: [] }), mode: 'export' },
  { name: 'several pages, every month', payroll: many, draft: baseDraft(), mode: 'raw' },
]
for (const doc of documents) test(`P235 document: ${doc.name}`, () => keep(`document: ${doc.name}`, documentOf(doc)))

test('P235: every collected timesheet, as the person’s own document and as an export', () => {
  for (const scenario of collectorScenarios()) {
    const input = scenario.input as Record<string, unknown>
    const payroll = collect(input)
    for (const mode of ['raw', 'export'] as const) {
      const out = documentOf({ name: scenario.name, payroll, draft: mode === 'raw' ? baseDraft() : signedBase, mode, timeZone: (input.timeZone as string) ?? LONDON })
      keep(`collected: ${scenario.name}, ${mode}`, { ...out, texts: undefined })
    }
  }
})

test('P235: notes, file names and stamps', () => {
  const notes = (history: typeof rateHistory, timeZone: string, currencyCode?: string) =>
    invoiceRateChangeNotes({ history, user: subjectWithManager, operatives: baseOperatives, periodStart: new Date('2026-01-01T00:00:00Z'), periodEnd: new Date('2026-12-31T00:00:00Z'), timeZone, currencyCode })
  const entry = (id: string, dayRate: number | null, payBasis: string, at: string) => ({ id, userId: 'u1', operativeId: 'op1', dayRate, payBasis, effectiveAt: new Date(at), createdAt: new Date(at) }) as never
  const extra = {
    byUserId: { U1: [entry('h1', 30, 'hourly', '2026-09-20T23:30:00Z'), entry('h1', 30, 'hourly', '2026-09-20T23:30:00Z'), entry('h2', null, 'day', '2026-10-01T00:00:00Z')], 'u-former': [entry('h3', 210, 'day', '2026-02-03T00:00:00Z')], stranger: [entry('h9', 1, 'day', '2026-02-03T00:00:00Z')] },
    byOperativeId: { OP1: [entry('h1', 30, 'hourly', '2026-09-20T23:30:00Z')], op2: [entry('h4', null, 'day', '2026-05-04T00:00:00Z'), entry('h5', 5, 'day', '2027-05-04T00:00:00Z')] },
  } as typeof rateHistory
  keep('rate notes', [notes(rateHistory, LONDON), notes(hourlyHistory, LONDON, 'EUR'), notes(extra, LONDON, 'GBP'), notes(extra, 'America/New_York', 'USD'), notes(extra, 'Pacific/Auckland', 'PLN')])
  keep('signature notes', [
    signatureNotes(baseDraft(), LONDON), signatureNotes(signedBase, LONDON), signatureNotes(signedBase, 'America/New_York'),
    signatureNotes({ ...signedBase, operativeSignedByName: '' }, LONDON), signatureNotes({ ...signedBase, managerSignedAt: null }, LONDON),
  ])
  keep('stamps', [
    paymentRunDateStamp(START, END, LONDON), paymentRunDateStamp(START, END, 'America/New_York'), paymentRunDateStamp(new Date('2026-12-15T00:00:00Z'), new Date('2027-01-04T00:00:00Z'), LONDON),
    timesheetExportFileName('Ada Booked', '16.09.26 30.09.26'),
    ...['Ada Booked', ' A/B\\C:?%*|<>" D ', '', '///'].map((name) => timesheetInvoicePdfFileName(name, GENERATED)),
  ])
  keep('rebuilt', [exportRebuiltPdfNote('5 Oct 2026, 09:07'), exportedPdfIsRebuilt(baseDraft()), exportedPdfIsRebuilt(signed)])
})

test('P235: a version’s REV label, number and note', () => {
  const data = (amount: number, userId = 'u1ABC99') => ({ userId, exportedAt: MGR_SIGNED, weeklyReportOverride: { lines: [storedLine({ amount })], priceWork: [], expenses: [] } })
  const version = (revision: number, held: Record<string, unknown>) => ({ documentId: `timesheet_u1_1789513200${revision ? `_rev${revision}` : ''}`, revision, data: held }) as TimesheetVersion
  const chain = [version(0, data(225)), version(1, data(269.12)), version(2, data(200))]
  keep('revision copy', [
    ...chain.map((held, index) => timesheetRevisionCopy({ documentId: held.documentId, chain, total: [225, 269.12, 200][index], currency: 'GBP' })),
    timesheetRevisionCopy({ documentId: chain[1].documentId, chain: [version(0, { userId: 'u1' }), chain[1]], total: 10, currency: 'EUR' }),
    timesheetRevisionCopy({ documentId: chain[1].documentId, chain: [chain[1]], total: 10, currency: 'EUR' }),
    timesheetRevisionCopy({ documentId: 'junk', chain: [], total: null, currency: 'GBP' }),
  ])
})

test('P235: why a sheet was left out, and the words after an export', () => {
  const base = { bookingsChanged: true, waitingFor: 'person', changed: true, reopened: true, changedBookingIds: ['b'], addedBookingIds: [], removedBookingIds: [], payChangedBookingIds: [], snapshotGapBookingIds: [] }
  const changes: Array<[string, unknown, unknown]> = [
    ['unreadable', null, null],
    ['person', base, null],
    ['line manager, unsigned again', { ...base, waitingFor: 'lineManager' }, null],
    ['line manager, person signed again', { ...base, waitingFor: 'lineManager' }, { operativeSignedAt: 2_000_000_000_000, managerSignedAt: 1_900_000_000_000 }],
    ['snapshot gap', { ...base, waitingFor: 'lineManager', snapshotGapOnly: true }, null],
    ['pay, person', { ...base, changedBookingIds: [], payChangedBookingIds: ['b'] }, null],
    ['pay, line manager', { ...base, changedBookingIds: [], payChangedBookingIds: ['b'], waitingFor: 'lineManager' }, null],
    ['late extras', { ...base, bookingsChanged: false, waitingFor: 'lineManager', reviewerMessage: 'x' }, null],
  ]
  keep('skip reasons', Object.fromEntries(changes.map(([name, change, sheet]) => [name, exportSkipReason(change as never, sheet as never)])))
  const reasons = ['signedEntriesChanged', 'lateExtras', 'payCounterSign', 'payChanged', 'bookingsSignOffAgain', 'bookingsCounterSign', 'bookingsChanged', 'lateExtras'] as ExportSkipReason[]
  keep('skip lines', [exportSkipSummaryLines([]), exportSkipSummaryLines(reasons.map((reason, index) => ({ name: `P${index}`, reason })))])
  keep('pay refusal', (['ready', 'loading', 'failed'] as const).map((status) => exportedPdfPayRefusal(status, 'Ada')))
  const message = { stamped: [], notSent: [], emailProblem: null, recipientEmail: 'pat@x.com', sentCount: 0, backupSkipped: [], skipped: [], stampError: null }
  keep('messages', [
    exportSummaryMessage(message),
    exportSummaryMessage({ ...message, stampError: 'offline', skipped: ['Ada'] }),
    exportSummaryMessage({ ...message, stamped: ['Ada', 'Bo'], sentCount: 2 }),
    exportSummaryMessage({ ...message, stamped: ['Ada', 'Bo'], sentCount: 1, notSent: ['Bo (bad)'], backupSkipped: ['Ada'], skipped: ['Cy'] }),
    exportSummaryMessage({ ...message, stamped: ['Ada'], emailProblem: 'no email address on your account', recipientEmail: null }),
    exportSummaryMessage({ ...message, stamped: ['Ada', 'Bo'], sentCount: 2, stampError: 'offline', emailRuns: [{ run: '1 – 15 December 2026', sent: true, count: 1 }, { run: '16 – 31 December 2026', sent: false, count: 1 }] }),
    exportSummaryMessage({ ...message, stamped: ['Ada'], sentCount: 1, emailRuns: [{ run: '1 – 15 December 2026', sent: false, count: 1, reason: 'too large' }] }),
  ] as never)
  keep('recipient', [['Pat@x.com ', 'pat@x.com'], ['', 'Pat@X.com'], ['other@x.com', 'pat@x.com'], ['pat@x.com', ''], [null, null]].map(([requested, callerEmail]) => timesheetExportRecipientCheck({ requested, callerEmail })))
})

test('P235: one email per pay run', () => {
  const run = (start: string, end: string) => ({ start: new Date(start), end: new Date(end) })
  const december = run('2026-12-01T00:00:00Z', '2026-12-15T00:00:00Z')
  const november = run('2026-11-16T00:00:00Z', '2026-11-30T00:00:00Z')
  const file = (name: string, link = true) => ({ link: link ? { fileName: `${name}.pdf`, url: `https://firebasestorage.googleapis.com/${name}` } : null, attachment: { fileName: `${name}.pdf`, content: 'JVBERg==' } })
  const failed = { link: null, attachment: null }
  const cases = {
    'two runs, oldest first': [[december, file('Ada')], [november, file('Bo', false)], [december, file('Cy')]],
    'a run whose files all failed': [[december, failed], [november, file('Bo')]],
    'one file failed': [[december, failed], [december, file('Cy', false)]],
    nothing: [],
  }
  for (const [name, rows] of Object.entries(cases)) for (const zone of [LONDON, 'America/New_York']) keep(`email: ${name}, ${zone}`, exportEmailPayloads(rows as never, zone))
})

test('P235: every recorded answer is still checked', () => {
  if (!WRITE) assert.deepEqual(Object.keys(golden).filter((name) => !checked.has(name)), [])
})
