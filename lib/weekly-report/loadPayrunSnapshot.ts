/**
 * Rulebook §7: the Payrun Snapshot's reads (Weekly report, admins only — `canOpenWeeklyReport`). Admins read every
 * overtime request, overtime report, claim report, price work and expense item (`overtimeViewer` in firestore.rules) and
 * every timesheet in `settings`. Nothing is written. Online only: a read that fails stops the Snapshot
 * (`reportReadsCheck`), never shows part of it.
 */
import { collection, getDocsFromServer } from 'firebase/firestore'
import {
  EXPENSE_ITEMS_COLLECTION,
  OVERTIME_REPORTS_COLLECTION,
  OVERTIME_REQUESTS_COLLECTION,
  OVERTIME_REVIEWS_COLLECTION,
  PAYE_CLAIM_REPORTS_COLLECTION,
  PRICE_WORK_ITEMS_COLLECTION,
  parseExpenseDocument,
  parseOvertimeReportDocument,
  parseOvertimeRequestDocument,
  parseOvertimeReviewDocument,
  parsePayeClaimReportDocument,
  parsePayrunSnapshotSheet,
  parsePriceWorkDocument,
  personIdSet,
  recordDatesOffCalendar,
  reportReadsCheck,
  STORED_DATE_UNREAD_MESSAGE,
  weeklyReportPersonName,
  type ExpenseItem,
  type PayrunSnapshotInput,
  type PayrunSnapshotSheet,
  type PriceWorkItem,
} from '@/lib/canonical'
import { db } from '@/lib/firebase/config'
import { rulebookPerson } from '@/lib/staff/rulebookPeople'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import { draftFromFirestoreMap } from '@/lib/timesheets/timesheetStorage'
import { readReportLists, type WeeklyReportLists } from '@/lib/weekly-report/reportLists'
import { employmentTypeUnreadNames, readOrNull, readStoredTimesheets, readTimesheetsOf } from '@/lib/weekly-report/reportReads'
import type { User } from '@/types'

export type PayrunSnapshotLoaded = Omit<PayrunSnapshotInput, 'roster' | 'organization' | 'period' | 'timeZone' | 'bookings' | 'operatives' | 'sheets'> & {
  /** Rulebook 1.47.0: each sheet with its stored draft, so its booking changes can be read (`bookingsChange`). */
  sheets: Array<PayrunSnapshotSheet & { draft?: TimesheetDraft }>
}

async function readAll<T>(organizationId: string, name: string, parse: (id: string, data: Record<string, unknown>) => T): Promise<T[]> {
  const snap = await getDocsFromServer(collection(db, 'organizations', organizationId, name))
  if (snap.docs.some((row) => recordDatesOffCalendar(name, row.data()))) throw new Error(STORED_DATE_UNREAD_MESSAGE)
  return snap.docs.map((row) => parse(row.id, row.data()))
}

/** The reads behind the Snapshot. Each rejects when it could not be made; an empty answer means there is nothing. */
export type PayrunSnapshotReaders = {
  /** Which of the bookings, jobs and operatives that the page shows did not load (`readReportLists`). */
  lists: () => Promise<Pick<WeeklyReportLists, 'bookingsFailed' | 'operativesFailed'>>
  timesheets: (userId: string) => ReturnType<typeof readStoredTimesheets>
  records: () => Promise<Omit<PayrunSnapshotLoaded, 'sheets'>>
}

export function snapshotReaders(organizationId: string, timeZone: string): PayrunSnapshotReaders {
  return {
    lists: () => readReportLists(organizationId, undefined, 'snapshot'),
    // The same query User Timesheets and the weekly report make, one per id.
    timesheets: (userId) => readStoredTimesheets(organizationId, userId),
    records: async () => {
      const [overtimeRequests, overtimeReviews, overtimeReports, payeClaimReports, priceWork, expenses] = await Promise.all([
        readAll(organizationId, OVERTIME_REQUESTS_COLLECTION, parseOvertimeRequestDocument),
        readAll(organizationId, OVERTIME_REVIEWS_COLLECTION, parseOvertimeReviewDocument),
        readAll(organizationId, OVERTIME_REPORTS_COLLECTION, parseOvertimeReportDocument),
        readAll(organizationId, PAYE_CLAIM_REPORTS_COLLECTION, parsePayeClaimReportDocument),
        readAll<PriceWorkItem>(organizationId, PRICE_WORK_ITEMS_COLLECTION, (id, data) => parsePriceWorkDocument(id, data, { timeZone, organizationId }) as PriceWorkItem),
        readAll<ExpenseItem>(organizationId, EXPENSE_ITEMS_COLLECTION, (id, data) => parseExpenseDocument(id, data, { timeZone, organizationId }) as ExpenseItem),
      ])
      return { overtimeRequests, overtimeReviews, overtimeReports, payeClaimReports, priceWork, expenses }
    },
  }
}

/**
 * Reads everything the Snapshot needs once (the period changes only filter it): every overtime request and report,
 * every overtime review (1.33.0: a report's out-of-date check reads its range's live lines), every claim report, price
 * work and expense item of the company, and the timesheets of everyone on the roster. The bookings, jobs and operatives
 * come from the caller (the weekly report already holds every booking, `fullHistory`), and are checked here. `message`
 * (`reportReadsCheck`, rulebook §7): something could not be read, naming the people, so there is no Snapshot until a retry
 * reads it all.
 */
export async function loadPayrunSnapshotInputs(
  input: { organizationId: string; users: ReadonlyArray<User>; timeZone: string },
  readers: PayrunSnapshotReaders = snapshotReaders(input.organizationId, input.timeZone)
): Promise<{ message: null; loaded: PayrunSnapshotLoaded } | { message: string }> {
  const { timeZone } = input
  // Every id each person goes by (own id, former invite ids, same-email ids, roster rows on their email): `personIdSet`.
  const users = input.users.filter((user) => user && user.id)
  const roster = users.map((user) => rulebookPerson(user, input.users))
  const people = roster.map((person, index) => ({
    name: weeklyReportPersonName(users[index], null),
    userIds: personIdSet(person, roster).map((id) => String(id ?? '').trim()).filter(Boolean),
  }))
  const [lists, timesheets, records] = await Promise.all([readers.lists(), readTimesheetsOf(people, readers.timesheets), readOrNull(readers.records)])
  const check = reportReadsCheck({ bookingsFailed: lists.bookingsFailed, operativesFailed: lists.operativesFailed, payFailedNames: employmentTypeUnreadNames(users), timesheetsFailedNames: timesheets.failedNames, payrunRecordsFailed: !records })
  if (check.message !== null || !records) return { message: check.message ?? '' }
  const sheets = timesheets.documents.flatMap((row) => {
    const sheet = parsePayrunSnapshotSheet(row.id, row.data, timeZone)
    // 1.47.0: the stored sheet as a draft (no signature images), for `signedTimesheetBookingChanges`.
    return sheet ? [{ ...sheet, draft: draftFromFirestoreMap(row.data, { includeSignatures: false, sheetDocId: row.id, timeZone }) }] : []
  })
  return { message: null, loaded: { sheets, ...records } }
}
