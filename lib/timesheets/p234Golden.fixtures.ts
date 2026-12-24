/** P234: the stored sheets, edits and writers of `p234Golden.test.ts` (also used by its rules test). */
import type { TimesheetDraft } from './timesheetDraft.ts'
import type { TimesheetEntryReview } from '../canonical/index.ts'

export const NOW = Date.parse('2026-12-01T10:15:30.125Z')
export const ORG = 'org1'
export const WEEK_START = new Date('2026-11-16T00:00:00Z')
export const WEEK_END = new Date('2026-11-30T00:00:00Z')
export const DOC = `timesheet_u1_${WEEK_START.getTime() / 1000}`

export type GoldenDraft = TimesheetDraft
export type GoldenStorage = {
  draftFromFirestoreMap: (data: Record<string, unknown>, options?: { sheetDocId?: string | null; timeZone?: string; ownerUserIds?: string[] }) => TimesheetDraft
  draftToFirestoreMap: (draft: TimesheetDraft) => Record<string, unknown>
  saveTimesheetDraft: (input: Record<string, unknown>) => Promise<Record<string, TimesheetEntryReview> | null>
  stampTimesheetExport: (input: Record<string, unknown>) => Promise<{ result: string }>
  createTimesheetRevision: (input: Record<string, unknown>) => Promise<unknown>
}
export type StoredSheet = {
  documentId: string
  data: Record<string, unknown> | null
  weekStart: Date
  weekEnd: Date | null
  missing?: boolean
  unreadable?: boolean
}

const evidence = (name: string) => [{ path: `organizations/${ORG}/payeClaims/u1/${name}.jpg`, name: `${name}.jpg`, kind: 'photo', contentType: 'image/jpeg' }]

/** `Stamp` is the SDK's `Timestamp` (or any stand-in taking seconds and nanoseconds). */
export function storedSheets(Stamp: new (seconds: number, nanoseconds: number) => unknown): Record<string, StoredSheet> {
  const ts = (iso: string, nanos?: number) => {
    const ms = Date.parse(iso)
    return new Stamp(Math.floor(ms / 1000), nanos ?? (ms % 1000) * 1_000_000)
  }
  const identity = { userId: 'u1', weekStart: ts('2026-11-16T00:00:00Z'), weekEnd: ts('2026-11-30T00:00:00Z'), weekStartKey: '2026-11-16', weekEndKey: '2026-11-30' }
  const expense = { id: 'EXP-1', title: 'Parking', details: 'Site visit', jobNumber: '', date: ts('2026-11-17T00:00:00Z'), amount: 12.5, receiptName: '', evidence: evidence('u1_1'), managerDecision: 'pending', managerRevisedAmount: null }
  const priceWork = { id: 'pw-1', title: 'Boxing in', details: '', jobNumber: 'C646', agreedManagerName: 'Pat Lee', startDate: ts('2026-11-18T00:00:00Z'), endDate: ts('2026-11-19T00:00:00Z'), amount: 300, managerDecision: 'pending', managerRevisedAmount: null }
  const signedBookings = [
    { bookingId: 'b1', collection: 'bookings', fingerprint: '2026-11-16|FULL DAY||||0|', personId: 'u1', place: 'job:p1', amountPence: 25000 },
    { bookingId: 'b2', collection: 'managerSiteBookings', fingerprint: '2026-11-17|AM||||0|', personId: 'u1' },
  ]
  const open = {
    ...identity, managerNote: 'Hello', operativeSignedAt: null, operativeSignedByName: '', operativeSignatureImageBase64: '', managerSignedAt: null, managerSignedByName: '', managerSignedByUserId: '', managerSignatureImageBase64: '', approvedAt: null, approvedByName: '', exportedAt: null,
    expenseEntries: [expense], priceWorkEntries: [priceWork], payrollLineReviews: {}, weeklyReportOverride: null, updatedAt: ts('2026-11-20T09:00:00Z', 123_456_000), updatedBy: 'u1', updatedFrom: 'ios',
  }
  const signed = {
    ...open, operativeSignedAt: ts('2026-11-30T17:00:00.250Z'), operativeSignedByName: 'Sam Jones', operativeSignatureImageBase64: 'c2ln', operativeSignedBookings: signedBookings,
    operativeSignedBookingsAt: ts('2026-11-30T17:00:01Z', 987_654_000), operativeSignedBookingsSignedAt: ts('2026-11-30T17:00:00.250Z'),
  }
  const override = {
    approvedAt: ts('2026-11-30T18:00:00Z'), approvedByUserId: 'm1', approvedByName: 'Pat Lee', selfSigned: false,
    lines: [
      { id: 'op-b1', date: ts('2026-11-16T00:00:00Z'), jobNumber: 'C646', projectName: '1 Carnaby Street', locationKind: 'project', details: 'FULL DAY', paidHours: 8, days: 1, amount: 250, payBasis: 'day', isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved', bookingId: 'op-b1', bookingFingerprint: '2026-11-16|FULL DAY||||0|', bookingHadOvertimeLine: true, appliedReviewKey: '' },
      { id: 'op-b1-ot', date: ts('2026-11-16T00:00:00Z'), jobNumber: 'C646', projectName: '1 Carnaby Street', locationKind: 'project', details: '16:00–18:00', paidHours: 2, days: 0.25, amount: 93.75, payBasis: 'day', isPayeDay: false, isLeave: false, isOvertime: true, otMultiplier: 1.5, otBaseDayRate: 250, otDayRateHours: 8, decision: 'approved', bookingId: 'op-b1', reviewPartOf: 'op-b1' },
    ],
    priceWork: [{ id: 'pw-1', title: 'Boxing in', details: '', jobNumber: 'C646', date: ts('2026-11-18T00:00:00Z'), amount: 300, decision: 'approved' }],
    expenses: [{ id: 'EXP-1', title: 'Parking', details: 'Site visit', jobNumber: '', date: ts('2026-11-17T00:00:00Z'), amount: 12.5, decision: 'approved' }],
  }
  const counterSigned = {
    ...signed, managerSignedAt: ts('2026-11-30T18:00:00Z'), managerSignedByName: 'Pat Lee', managerSignedByUserId: 'm1', managerSignatureImageBase64: 'bWdy', approvedAt: ts('2026-11-30T18:00:00Z'), approvedByName: 'Pat Lee', weeklyReportOverride: override,
    payrollLineReviews: {
      'op-b1': { decision: 'approved', revisedAmount: null },
      'op-b2': { decision: 'edited', revisedAmount: 120.5, revisedStandardHours: 4, revisedOvertimeHours: 0, revisedOvertimeClockHours: 0, revisedOvertimeMultiplier: null, revisedStandardAmount: 120.5, revisedOvertimeAmount: 0, reviewedBookingFingerprint: '2026-11-17|AM||||0|' },
    },
    extraEntryReviews: { 'pw-1': { decision: 'approved', revisedAmount: null, reviewedAmount: 300, reviewedByUserId: 'm1', reviewedAtMs: Date.parse('2026-11-30T18:00:00Z') } },
  }
  const late = { kind: 'expense', id: 'late-1', title: 'Fuel', details: '', jobNumber: '', date: ts('2026-11-21T00:00:00Z'), amount: 40, evidence: evidence('u1_2') }
  const exported = { ...counterSigned, exportedAt: ts('2026-12-01T08:00:00Z'), lateExtras: [late], extraEntryReviews: { ...counterSigned.extraEntryReviews, 'late-1': { decision: 'approved', revisedAmount: null, reviewedAmount: 40, reviewedByUserId: 'm1', reviewedAtMs: 1, lateExtra: true } } }
  const revisionFields = { ...identity, expenseEntries: [expense], priceWorkEntries: [priceWork], extraEntryReviews: counterSigned.extraEntryReviews, payrollLineReviews: {}, revisionOf: DOC, revision: 1, previousVersionId: DOC, revisionCreatedAt: ts('2026-12-01T09:00:00Z', 5_000) }
  const base = { documentId: DOC, weekStart: WEEK_START, weekEnd: WEEK_END }
  const { operativeSignedAt: _signedAt, ...shaped } = open
  void _signedAt
  return {
    none: { ...base, data: null },
    open: { ...base, data: open },
    signed: { ...base, data: signed },
    counterSigned: { ...base, data: counterSigned },
    exported: { ...base, data: exported },
    hiddenLateRows: {
      ...base,
      data: {
        ...counterSigned,
        lateExtras: [
          { kind: 'expense', id: 'hidden-blank', title: '  ', amount: 5, date: ts('2026-11-22T00:00:00Z', 1_500) },
          late,
          { kind: 'expense', id: 'LATE-1', title: 'Fuel copy', amount: 41, date: { seconds: 1_795_305_600, nanoseconds: 0 } },
          { id: 'no-kind', title: 'No kind', nested: { at: ts('2026-11-22T00:00:00Z'), list: [1, null] } },
          'not a row',
        ],
      },
    },
    revision: { ...base, documentId: `${DOC}_rev1`, data: { ...revisionFields, revisionCreatedBy: 'u1' } },
    draftRevision: { ...base, documentId: `${DOC}_rev1`, data: { ...revisionFields, revisionCreatedBy: 'm1', revisionDraft: true } },
    timestampShapes: {
      ...base,
      data: {
        ...shaped,
        operativeSignedAt: { seconds: 1_796_058_000, nanoseconds: 250_000_000 },
        operativeSignedByName: 'Sam Jones',
        managerSignedAt: '2026-11-30T18:00:00.000Z',
        approvedAt: 1_796_061_600,
        exportedAt: null,
        operativeSignedBookingsAt: new Date('2026-11-30T17:00:01Z'),
        operativeSignedBookingsSignedAt: 1_796_058_000_250,
        expenseEntries: [{ ...expense, date: '2026-11-17' }, { ...expense, id: 'exp-2', date: { _seconds: 1_794_960_000, _nanoseconds: 0 } }],
        priceWorkEntries: [{ ...priceWork, startDate: new Date('2026-11-18T00:00:00Z'), endDate: ts('2026-11-19T00:00:00Z', 999_999_999) }],
        weeklyReportOverride: { ...override, approvedAt: 1_796_061_600_000 },
      },
    },
    otherCase: {
      ...base,
      documentId: DOC.replace('u1', 'U1'),
      data: { ...signed, userId: 'U1', expenseEntries: [{ ...expense, id: 'exp-1' }], extraEntryReviews: { 'EXP-1': { decision: 'declined', revisedAmount: null, reviewedAmount: 12.5, reviewedByUserId: 'M1', reviewedAtMs: 2 } } },
    },
    old: {
      ...base,
      documentId: 'timesheet_u1_2026-11-16',
      data: { weekStart: identity.weekStart, operativeSignedAt: null, expenseEntries: [{ title: 'Old expense', amount: '7', receiptName: 'receipt.jpg' }], priceWorkEntries: [{ title: 'Old price work', amount: 90 }] },
    },
    unreadable: { ...base, data: open, unreadable: true },
    noEnd: { ...base, weekEnd: null, data: { ...open, weekEndKey: undefined, weekEnd: undefined } },
    deletedMeanwhile: { ...base, data: signed, missing: true },
  }
}

const signature = { operativeSignedAt: new Date(NOW), operativeSignedByName: 'Sam Jones', operativeSignatureImageBase64: 'bmV3' }
const signedRecord = { operativeSignedBookings: [{ bookingId: 'b9', collection: 'bookings', fingerprint: 'f9', personId: 'u1', place: 'job:p1', amountPence: 100 }], operativeSignedBookingsSignedAt: new Date(NOW), operativeSignedBookingsAtPending: true }
const snapshot = {
  approvedAt: new Date(NOW), approvedByUserId: 'm1', approvedByName: 'Pat Lee', selfSigned: false,
  lines: [{ id: 'op-b9', date: WEEK_START, jobNumber: 'C1', projectName: 'Site', locationKind: 'project', details: '', paidHours: 8, days: 1, amount: 200, payBasis: 'day' as const, isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved' as const, bookingId: 'op-b9' }],
  priceWork: [], expenses: [],
}
const newExpense = { id: 'new-exp', title: 'Tube', details: '', jobNumber: 'C1', date: new Date('2026-11-20T00:00:00Z'), amount: 6.8, receiptName: '', evidence: evidence('u1_3') as never, managerDecision: 'pending' as const, managerRevisedAmount: null }
const newPriceWork = { id: 'new-pw', title: 'Second fix', details: 'Kitchen', jobNumber: 'C1', agreedManagerName: 'Pat Lee', startDate: new Date('2026-11-20T00:00:00Z'), endDate: null, amount: 150, managerDecision: 'pending' as const, managerRevisedAmount: null }

export const edits: Record<string, (draft: GoldenDraft) => GoldenDraft> = {
  nothing: (draft) => draft,
  ownerNote: (draft) => ({ ...draft, managerNote: 'Please check Tuesday' }),
  ownerExtras: (draft) => ({ ...draft, expenseEntries: [...draft.expenseEntries, newExpense], priceWorkEntries: [...draft.priceWorkEntries.slice(1), newPriceWork] }),
  ownerSigns: (draft) => ({ ...draft, ...signature, ...signedRecord }),
  clearsSignature: (draft) => ({ ...draft, operativeSignedAt: null, operativeSignedByName: null, operativeSignatureImageBase64: null, operativeSignedBookings: null, operativeSignedBookingsAt: null, operativeSignedBookingsSignedAt: null }),
  selfSigns: (draft) => ({ ...draft, ...signature, ...signedRecord, weeklyReportOverride: { ...snapshot, selfSigned: true, approvedByUserId: 'u1' } }),
  ownerLateExtra: (draft) => ({ ...draft, lateExtras: [...(draft.lateExtras ?? []), { ...newExpense, id: 'late-9', kind: 'expense' as const }, { ...newPriceWork, id: 'late-10', kind: 'priceWork' as const }] }),
  reviewerDecides: (draft) => ({
    ...draft,
    expenseEntries: draft.expenseEntries.map((entry) => ({ ...entry, managerDecision: 'edited' as const, managerRevisedAmount: 10 })),
    priceWorkEntries: draft.priceWorkEntries.map((entry) => ({ ...entry, managerDecision: 'declined' as const })),
    lateExtras: draft.lateExtras?.map((entry) => ({ ...entry, managerDecision: 'approved' as const })),
    payrollLineReviews: { ...draft.payrollLineReviews, 'op-b9': { decision: 'declined' as const, revisedAmount: null } },
  }),
  reviewerSigns: (draft) => ({ ...draft, managerSignedAt: new Date(NOW), managerSignedByName: 'Pat Lee', managerSignedByUserId: 'm1', managerSignatureImageBase64: 'bWdy', weeklyReportOverride: snapshot }),
  reviewerExports: (draft) => ({ ...draft, exportedAt: new Date(NOW) }),
  badExpense: (draft) => ({ ...draft, expenseEntries: [...draft.expenseEntries, { ...newExpense, evidence: [] }] }),
  badPriceWork: (draft) => ({ ...draft, priceWorkEntries: [...draft.priceWorkEntries, { ...newPriceWork, jobNumber: '' }] }),
  badLateExtra: (draft) => ({ ...draft, lateExtras: [{ ...newExpense, id: 'late-9', evidence: [], kind: 'expense' as const }] }),
}

export const writers: Record<string, { uid: string; access?: { reviewer?: boolean; subjectHasLineManager?: boolean; makingChanges?: boolean } }> = {
  owner: { uid: 'u1', access: { reviewer: false, subjectHasLineManager: true } },
  selfSigned: { uid: 'u1', access: { reviewer: false, subjectHasLineManager: false } },
  reviewer: { uid: 'm1', access: { reviewer: true, subjectHasLineManager: true } },
  makingChanges: { uid: 'm1', access: { reviewer: true, subjectHasLineManager: true, makingChanges: true } },
  unstated: { uid: 'm1' },
}
