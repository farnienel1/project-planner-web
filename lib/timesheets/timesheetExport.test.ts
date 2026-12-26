import { test } from 'node:test'
import assert from 'node:assert/strict'
import { managerExportEmailHTML, paymentRunDateStamp, invoiceRateChangeNotes, timesheetExportFileName, invoiceLinesForTimesheet, invoiceLinesTotal, pdfBytesToBase64 } from './timesheetExport.ts'
import type { User } from '../../types/index.ts'
import { emptyDayRateHistory } from './dayRateHistoryStorage.ts'
import { emptyTimesheetDraft } from './timesheetDraft.ts'
import type { TimesheetPayrollSummary } from './timesheetPayrollCollector.ts'

test('paymentRunDateStamp matches iOS dd.MM.yy dd.MM.yy', () => {
  assert.equal(
    paymentRunDateStamp(new Date('2026-09-16T12:00:00Z'), new Date('2026-09-30T12:00:00Z'), 'Europe/London'),
    '16.09.26 30.09.26'
  )
})

test('manager export email lists download links for filing', () => {
  const html = managerExportEmailHTML({
    recipientName: 'Alex',
    weekTitle: '16 – 30 September 2026',
    paymentRunStamp: '16.09.26 30.09.26',
    organizationName: 'Acme',
    attachmentNames: ['Ada Booked timesheet for payment run date 16.09.26 30.09.26.pdf'],
    downloadLinks: [
      {
        fileName: 'Ada Booked timesheet for payment run date 16.09.26 30.09.26.pdf',
        url: 'https://example.com/export.pdf',
      },
    ],
    timesheetCount: 1,
  })
  assert.match(html, /Signed timesheets for filing/)
  assert.match(html, /Hello Alex/)
  assert.match(html, /https:\/\/example.com\/export.pdf/)
  assert.match(html, /16.09.26 30.09.26/)
  assert.match(html, /attached, with backup download links/)
  assert.equal(/cannot attach files/i.test(html), false)
})

test('timesheetExportFileName matches iOS PDF naming', () => {
  assert.equal(
    timesheetExportFileName('Ada Booked', '16.09.26 30.09.26'),
    'Ada Booked timesheet for payment run date 16.09.26 30.09.26.pdf'
  )
})

test('pdfBytesToBase64 round-trips PDF bytes', () => {
  const bytes = Buffer.from('%PDF-1.4 test')
  const encoded = pdfBytesToBase64(new Uint8Array(bytes))
  assert.equal(Buffer.from(encoded, 'base64').toString(), '%PDF-1.4 test')
})

test('invoiceRateChangeNotes includes in-period user history like iOS', () => {
  const user = {
    id: 'u1',
    email: 'ada@x.com',
    firstName: 'Ada',
    surname: 'Booked',
    organizationId: 'org',
    role: 'operative',
    passwordSet: true,
    policyAccepted: true,
    permissions: {
      adminAccess: false,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: true,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
    isSuperAdmin: false,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as User
  const notes = invoiceRateChangeNotes({
    history: {
      ...emptyDayRateHistory(),
      byUserId: {
        u1: [
          {
            id: 'h1',
            userId: 'u1',
            dayRate: 220,
            effectiveAt: new Date('2026-09-20T00:00:00Z'),
            createdAt: new Date('2026-09-20T00:00:00Z'),
          },
          {
            id: 'h0',
            userId: 'u1',
            dayRate: 180,
            effectiveAt: new Date('2026-01-01T00:00:00Z'),
            createdAt: new Date('2026-01-01T00:00:00Z'),
          },
        ],
      },
    },
    user,
    operatives: [],
    periodStart: new Date('2026-09-16T00:00:00Z'),
    periodEnd: new Date('2026-09-30T00:00:00Z'),
    timeZone: 'Europe/London',
  })
  assert.equal(notes.length, 1)
  assert.match(notes[0], /Rate updated to £220.00/)
})

test('Email and export PDF leaves out declined days and extras, and uses revised extra amounts', () => {
  const payroll: TimesheetPayrollSummary = {
    totalHours: 16,
    overtimeHours: 0,
    shiftCount: 2,
    baseAmount: 400,
    overtimeAmount: 0,
    workAmount: 400,
    lineItems: [
      {
        id: 'day-1',
        date: new Date('2026-09-21T08:00:00Z'),
        jobNumber: 'J-1',
        projectName: 'Site One',
        details: '08:00 – 16:00',
        paidHours: 8,
        payrollBasis: 'dayRate',
        dayRate: 200,
        amount: 200,
        isPayeDay: false,
        isOvertimeLine: false,
        hasRate: true,
      },
      {
        id: 'day-2',
        date: new Date('2026-09-22T08:00:00Z'),
        jobNumber: 'J-1',
        projectName: 'Site One',
        details: '08:00 – 16:00',
        paidHours: 8,
        payrollBasis: 'dayRate',
        dayRate: 200,
        amount: 200,
        isPayeDay: false,
        isOvertimeLine: false,
        hasRate: true,
      },
    ],
  }
  const draft = {
    ...emptyTimesheetDraft(),
    payrollLineReviews: {
      'day-2': { decision: 'declined' as const, revisedAmount: null },
    },
    expenseEntries: [
      {
        id: 'e1',
        title: 'Parking',
        details: '',
        jobNumber: 'J-1',
        date: new Date('2026-09-21T08:00:00Z'),
        amount: 12,
        managerDecision: 'declined' as const,
      },
    ],
    priceWorkEntries: [
      {
        id: 'p1',
        title: 'Extra first fix',
        details: '',
        jobNumber: 'J-1',
        agreedManagerName: 'Pat',
        startDate: new Date('2026-09-21T08:00:00Z'),
        amount: 80,
        managerDecision: 'edited' as const,
        managerRevisedAmount: 60,
      },
    ],
  }
  const exported = invoiceLinesForTimesheet({
    payroll,
    draft,
    timeZone: 'Europe/London',
    extrasMode: 'export',
  })
  assert.equal(
    exported.some((line) => line.description.includes('Parking')),
    false
  )
  // 1.167.0: the declined day is left out before a line manager signs too, as in the copy the signature makes. A sheet
  // exported without either keeps its 460.
  assert.equal(invoiceLinesTotal(exported), 260)
  const exportedBefore = { ...draft, exportedAt: new Date('2026-10-05T09:00:00Z') }
  assert.equal(invoiceLinesTotal(invoiceLinesForTimesheet({ payroll, draft: exportedBefore, timeZone: 'Europe/London', extrasMode: 'export' })), 460)

  const generated = invoiceLinesForTimesheet({
    payroll,
    draft,
    timeZone: 'Europe/London',
    extrasMode: 'raw',
  })
  // 1.167.0: a declined entry is left out of the person's own document too (it was listed, £12 of the 492, before).
  assert.equal(
    generated.some((line) => line.description.includes('Parking')),
    false
  )
  assert.equal(invoiceLinesTotal(generated), 480)
  const undecided = invoiceLinesForTimesheet({
    payroll,
    draft: { ...draft, expenseEntries: draft.expenseEntries.map((entry) => ({ ...entry, managerDecision: 'pending' as const })) },
    timeZone: 'Europe/London',
    extrasMode: 'raw',
  })
  assert.equal(invoiceLinesTotal(undecided), 492)
  const parking = undecided.find((line) => line.projectName === 'Expense')
  assert.equal(parking?.jobNumber, '—')
  // 17 Nov: a price work / expense row shows its title (and description), never "0h · rate not set".
  assert.equal(parking?.details, 'Parking')
  const priceWork = exported.find((line) => line.projectName === 'Price work')
  assert.equal(priceWork?.projectName, 'Price work')
  assert.equal(priceWork?.details, 'Extra first fix')
  assert.equal(priceWork?.amount, 60)
})

test('1.36.0 FU-5: invoiceRateChangeNotes includes history under a former invite id and every operatives row, without case', () => {
  const notes = invoiceRateChangeNotes({
    history: {
      byUserId: {
        'INVITE-OLD': [{ id: 'h1', userId: 'INVITE-OLD', dayRate: 230, effectiveAt: new Date('2026-09-20T00:00:00Z'), createdAt: new Date('2026-09-20T00:00:00Z') }],
      },
      byOperativeId: {
        'OP-2': [{ id: 'h2', userId: '', operativeId: 'OP-2', dayRate: 240, effectiveAt: new Date('2026-09-22T00:00:00Z'), createdAt: new Date('2026-09-22T00:00:00Z') }],
        'op-blank': [{ id: 'h3', userId: '', operativeId: 'op-blank', dayRate: 999, effectiveAt: new Date('2026-09-22T00:00:00Z'), createdAt: new Date('2026-09-22T00:00:00Z') }],
      },
    },
    user: { id: 'u1', email: 'ada@x.com', formerUserIds: ['invite-old'] } as unknown as User,
    operatives: [
      { id: 'op-2', email: 'Ada@x.com' },
      { id: 'op-blank', email: '' },
    ] as never,
    periodStart: new Date('2026-09-16T00:00:00Z'),
    periodEnd: new Date('2026-09-30T00:00:00Z'),
    timeZone: 'Europe/London',
  })
  assert.equal(notes.length, 2)
  assert.ok(notes.some((note) => /^Rate updated to £230.00/.test(note)))
  assert.ok(notes.some((note) => /^Operative rate updated to £240.00/.test(note)))
})

test('1.67.0 review (SF1): an edited day-rate overtime row on the invoice never shows a sum that does not add up to its amount', () => {
  const overtime = {
    id: 'op-b1-ot',
    date: new Date('2026-11-02T16:00:00Z'),
    jobNumber: 'J-1',
    projectName: 'Site One (Overtime)',
    details: '16:00–22:00',
    paidHours: 6,
    payrollBasis: 'dayRate' as const,
    dayRate: 337.5,
    amount: 238.24,
    isPayeDay: false,
    isOvertimeLine: true,
    hasRate: true,
    standardDayHours: 8.5,
    otMultiplier: 1.5,
    otBaseRate: 225,
  }
  const payroll: TimesheetPayrollSummary = {
    totalHours: 6, overtimeHours: 6, shiftCount: 1, baseAmount: 0, overtimeAmount: 238.24, workAmount: 238.24,
    lineItems: [overtime],
  }
  const unrevised = invoiceLinesForTimesheet({ payroll, draft: emptyTimesheetDraft(), timeZone: 'Europe/London', extrasMode: 'export' })
  assert.ok(unrevised[0].details.includes('6h × 1.5 = 9h · 9h × £26.47/h (rounded) = £238.24'), unrevised[0].details)
  const draft = {
    ...emptyTimesheetDraft(),
    managerSignedAt: new Date('2026-11-16T10:00:00Z'),
    payrollLineReviews: { 'op-b1-ot': { decision: 'edited' as const, revisedAmount: 300 } },
  }
  const revised = invoiceLinesForTimesheet({ payroll, draft, timeZone: 'Europe/London', extrasMode: 'export' })
  assert.equal(revised[0].amount, 300)
  assert.ok(!revised[0].details.includes('£26.47/h'), revised[0].details)
  // The hours and the rate, never as a sum of the amount paid (which has its own column) or of the live line's £238.24.
  assert.equal(revised[0].details, '16:00–22:00 · 0.71 days · £337.50/day')
})

test('1.70.0 (23 Nov): live invoice booking lines read their slot window (timesheetLineDisplay); amounts never change', async () => {
  const { DEFAULT_PAYROLL_POLICY } = await import('../canonical/organizationSettings.ts')
  const fullDay = {
    id: 'op-b1',
    date: new Date('2026-11-02T00:00:00Z'),
    jobNumber: 'J-1042',
    projectName: 'Station Road',
    details: 'FULL DAY',
    paidHours: 8,
    payrollBasis: 'dayRate' as const,
    dayRate: 200,
    amount: 200,
    isPayeDay: false,
    isOvertimeLine: false,
    hasRate: true,
    standardDayHours: 8,
  }
  const custom = { ...fullDay, id: 'op-b2', date: new Date('2026-11-03T00:00:00Z'), details: '07:00–12:00', paidHours: 5, amount: 125 }
  const office = { ...fullDay, id: 'mgr-b3', date: new Date('2026-11-04T00:00:00Z'), jobNumber: '—', projectName: 'Office', details: 'FULL DAY' }
  const payroll: TimesheetPayrollSummary = {
    totalHours: 21, overtimeHours: 0, shiftCount: 3, baseAmount: 525, overtimeAmount: 0, workAmount: 525,
    lineItems: [fullDay, custom, office],
  }
  const common = { payroll, draft: emptyTimesheetDraft(), timeZone: 'Europe/London', extrasMode: 'export' as const, standardDayHours: 8 }
  const plain = invoiceLinesForTimesheet(common)
  const withPolicy = invoiceLinesForTimesheet({ ...common, dayPolicyOn: () => DEFAULT_PAYROLL_POLICY })
  // Amounts and the total are the rulebook's (`timesheetInvoiceRows`), whatever the wording.
  assert.deepEqual(plain.map((line) => line.amount), [200, 125, 200])
  assert.deepEqual(withPolicy.map((line) => line.amount), [200, 125, 200])
  assert.equal(invoiceLinesTotal(withPolicy), 525)
  // The title is the stored job name or place; the job number stays in its own column (review of #414: never twice).
  assert.deepEqual(withPolicy.map((line) => line.projectName), ['Station Road', 'Station Road', 'Office'])
  assert.deepEqual(withPolicy.map((line) => line.jobNumber), ['J-1042', 'J-1042', '—'])
  assert.ok(withPolicy[0].description.startsWith('J-1042 Station Road · '))
  // A Full day line reads its window on that day; a custom line keeps its clock times once (no second prefix).
  assert.match(withPolicy[0].details, /^Full day \d{2}:\d{2}–\d{2}:\d{2} · /)
  assert.match(withPolicy[1].details, /^07:00–12:00 · /)
  assert.equal(withPolicy[1].details.indexOf('07:00–12:00', 1), -1)
  // Without the day's working hours the slot name still reads plainly.
  assert.match(plain[0].details, /^Full day · /)
  // The equation part is unchanged.
  assert.equal(withPolicy[0].details.split(' · ').slice(1).join(' · '), plain[0].details.split(' · ').slice(1).join(' · '))
})

test('1.74.0: the invoice runs booking by booking and leaves off the £0 standard row of an all-overtime booking; total unchanged', () => {
  const base = { jobNumber: 'C984', projectName: '71 Broadwick Street', payrollBasis: 'dayRate' as const, dayRate: 250, isPayeDay: false, hasRate: true, standardDayHours: 8.5 }
  const line = (id: string, day: string, over: Record<string, unknown>) => ({
    id,
    date: new Date(`${day}T00:00:00Z`),
    dayKey: day,
    bookingId: `op-${id.split('-')[1]}`,
    bookingCollection: 'bookings',
    isOvertimeLine: id.endsWith('-ot'),
    details: '',
    paidHours: 8.5,
    amount: 250,
    ...base,
    ...over,
  })
  const lineItems = [
    // Sunday 8 Nov 07:30–11:45, every hour at the multiplier: a 0h / £0 standard line and its overtime line.
    line('op-sun-normal', '2026-11-08', { paidHours: 0, amount: 0, details: '07:30–11:45', bookingStartTime: '07:30', bookingEndTime: '11:45' }),
    line('op-sun-ot', '2026-11-08', { projectName: '71 Broadwick Street (Overtime)', amount: 239.06, details: '07:30–11:45', otMultiplier: 2, bookingStartTime: '07:30', bookingEndTime: '11:45' }),
    // 11 Nov: two bookings, as the collector sorted them (both standard lines first).
    line('op-b-normal', '2026-11-11', { details: '07:30–16:00', bookingStartTime: '07:30', bookingEndTime: '17:00' }),
    line('op-a-normal', '2026-11-11', { details: '07:00–16:00', bookingStartTime: '07:00', bookingEndTime: '22:00' }),
    line('op-b-ot', '2026-11-11', { projectName: '71 Broadwick Street (Overtime)', paidHours: 1.5, amount: 44.12, details: '16:00–17:00', otMultiplier: 1.5, bookingStartTime: '07:30', bookingEndTime: '17:00' }),
    line('op-a-ot', '2026-11-11', { projectName: '71 Broadwick Street (Overtime)', paidHours: 9, amount: 264.71, details: '16:00–22:00', otMultiplier: 1.5, bookingStartTime: '07:00', bookingEndTime: '22:00' }),
  ]
  const payroll = { totalHours: 0, overtimeHours: 0, shiftCount: 3, baseAmount: 500, overtimeAmount: 547.89, workAmount: 1047.89, lineItems } as unknown as TimesheetPayrollSummary
  const rows = invoiceLinesForTimesheet({ payroll, draft: emptyTimesheetDraft(), timeZone: 'Europe/London', extrasMode: 'export', standardDayHours: 8.5 })
  assert.equal(rows.length, 5)
  assert.deepEqual(rows.map((row) => row.amount), [239.06, 250, 264.71, 250, 44.12])
  assert.equal(invoiceLinesTotal(rows), 1047.89)
  assert.equal(invoiceLinesTotal(rows), Math.round(lineItems.reduce((sum, row) => sum + row.amount, 0) * 100) / 100)
})

test('1.74.0 (owner answer 23 Nov, choice 6): a declined overtime row and its £0 standard row are both left off the invoice', () => {
  const base = { jobNumber: 'C984', projectName: '71 Broadwick Street', payrollBasis: 'dayRate' as const, dayRate: 250, isPayeDay: false, hasRate: true, standardDayHours: 8.5, bookingCollection: 'bookings' }
  const lineItems = [
    { ...base, id: 'op-sun-normal', bookingId: 'op-sun', date: new Date('2026-11-08T00:00:00Z'), dayKey: '2026-11-08', isOvertimeLine: false, details: '07:30–11:45', paidHours: 0, amount: 0 },
    { ...base, id: 'op-sun-ot', bookingId: 'op-sun', date: new Date('2026-11-08T00:00:00Z'), dayKey: '2026-11-08', isOvertimeLine: true, details: '07:30–11:45', paidHours: 8.5, amount: 239.06, otMultiplier: 2 },
    { ...base, id: 'op-mon-normal', bookingId: 'op-mon', date: new Date('2026-11-09T00:00:00Z'), dayKey: '2026-11-09', isOvertimeLine: false, details: '07:00–16:00', paidHours: 8.5, amount: 250 },
  ]
  const payroll = { totalHours: 0, overtimeHours: 0, shiftCount: 2, baseAmount: 250, overtimeAmount: 239.06, workAmount: 489.06, lineItems } as unknown as TimesheetPayrollSummary
  const draft = { ...emptyTimesheetDraft(), managerSignedAt: new Date('2026-11-20T09:00:00Z'), payrollLineReviews: { 'op-sun-ot': { decision: 'declined' as const, revisedAmount: null } } }
  const rows = invoiceLinesForTimesheet({ payroll, draft, timeZone: 'Europe/London', extrasMode: 'export', standardDayHours: 8.5 })
  assert.deepEqual(rows.map((row) => row.entryId), ['op-mon-normal'])
  assert.equal(invoiceLinesTotal(rows), 250)
})
