/**
 * Payrun Snapshot (rulebook §7, 1.33.0, owner decisions 6 Nov "Payrun Snapshot: build it", spec B).
 *
 * Weekly report (admins only, `canOpenWeeklyReport`) → Payrun Snapshot: one row per person showing, for one period,
 * where each person's pay paperwork stands. Read-only; nothing is stored; no export.
 *
 * Period (`payrunSnapshotPeriods`): the current PAYE payrun (`payePayrunPeriod`, §4.5), the current payment run that
 * self-employed timesheets have today (`paymentRunHoldingDay`, §4.5), or a custom range (`payrunSnapshotCustomPeriod`).
 *
 * Rows (`payrunSnapshotRows`): every active person (`rosterSegment` "active"), self-employed and PAYE, whatever period
 * is picked. An inactive, pending or deleted person is listed only when they have a timesheet, overtime request or
 * report, expense, price work item or claim report in the period. One row per person: roster rows that are the same
 * person (`personIdSet`) are one row, and every id they go by is matched.
 *
 * Columns: name; user level (`permissionLevelOf`: Admin / Manager / Operative, the Super Admin "Admin (Super Admin)");
 * employment type on the period's last day (`weeklyReportPayeDay`, with a note when it differed on the first day);
 * then four cells, each `{ state, label, tone, link }`:
 *   - Timesheet (self-employed): Not started / Submitted / Signed (`timesheetListBucket` with `hasActiveLineManager`;
 *     unsigned = Not started, awaiting the line manager = Submitted, fully signed or exported = Signed). Several pay
 *     runs in the period: the least-advanced state with a count ("Submitted · 2 of 4 signed"). PAYE: red "PAYE".
 *   - Overtime (PAYE): with an active line manager, Not started / Submitted (a request waiting for them) / Returned;
 *     with none, "Report generated: Yes / No" (a report marked out of date does not count). Self-employed: red
 *     "Self Employed".
 *   - Expenses and Price work (PAYE): "Report generated: Yes" when a saved report of that kind overlaps the period,
 *     else the item count ("2 items, no report" / "No items", `payeClaimsInRange`). Self-employed: red "Self Employed".
 * A cell's `link` names the page it opens — the person's timesheet for that pay run, or Users' Overtime / Expenses /
 * Price work for that person and range; the red cells have none. 1.116.0 (owner report 8 Dec): given the `viewer`, a
 * cell links only to a page that will show that person — the viewer's own row opens their own page (`scope: 'mine'`:
 * My Timesheets; My Overtime, Expenses & Price Work when `overtimeHubAccess` gives them `mine`), anyone else opens only
 * when the destination lists them (`userTimesheetSubjects` for a Timesheet cell, `overtimeUserSubjects` for the
 * others); otherwise `link` is null and the label is plain text. Both apps only render these rows.
 */

import { timesheetRevisionIsDraft } from './timesheetRevisionDraft'
import { zoneOrLondon } from './dayKeys'
import { hasActiveLineManager, isSuperAdminAccount, timesheetSelfSigned, type LeaveSelfBookUser } from './leaveRequests'
import { parseInvoicing } from './organizationSettings'
import {
  overtimeHubAccess,
  overtimePersonIds,
  overtimeReportIsOutOfDate,
  overtimeReportOutOfDate,
  overtimeUserSubjects,
  payeOvertimeLines,
  weeklyReportPayeDay,
  type OvertimeBookingInput,
  type OvertimeOrganization,
  type OvertimeReportSnapshot,
  type OvertimeRequestRecord,
  type OvertimeReviewRecord,
} from './payeOvertime'
import { payeClaimsInRange, type ExpenseItem, type PayeClaimKind, type PriceWorkItem } from './payeClaims'
import { PAYE_PAYDAY_NOT_SET_MESSAGE, payeCustomRange, payePayrunLabel, payePayrunPeriod } from './payePayrun'
import { formatPaymentRunDay, paymentRunLabel, paymentRunPayDate } from './paymentRuns'
import { EMPLOYMENT_TYPE_NOT_SET_LABEL } from './payRate'
import { permissionLevelOf, type PermissionLevel } from './permissionLevels'
import { idKey, personIdSet } from './personIds'
import {
  parseTimesheetStatusFields,
  pickTimesheetRowForPeriod,
  timesheetListBucket,
  signedRunsHoldRun,
  timesheetPaymentRunsInRange,
  timesheetPeriodKey,
  timesheetStoredStartDayKey,
  parseTimesheetRevisionDocId,
  timesheetVersionSignedOff,
  type TimesheetStatusFields,
} from './timesheetPeriod'
import { timesheetRevisionReportState, timesheetRevisionWaitingForLabel } from './timesheetRevisions'
import { signedTimesheetChangeForReports } from './timesheetBookingChanges'
import { timesheetReportWaiting, TIMESHEET_REPORT_AWAITING_RESIGN_LABEL, TIMESHEET_SNAPSHOT_AWAITING_APPROVAL_LABEL } from './timesheetClarity'
import { isAnonymisedDeletedProfile, isGhostUser, rosterPersonName, rosterSegment } from './userRosterSegment'
import { timesheetIsEmptyDraft } from './userTimesheetQueue'
import { paymentRunHoldingDay } from './weeklyReportTimesheets'

// MARK: - Copy

export const PAYRUN_SNAPSHOT_LABEL = 'Payrun Snapshot'
export const PAYRUN_SNAPSHOT_COLUMNS: ReadonlyArray<string> = ['Name', 'User level', 'Employment type', 'Timesheet', 'Overtime', 'Expenses', 'Price work']
export const PAYRUN_SNAPSHOT_PERIOD_LABELS = {
  paye: 'Current PAYE period',
  paymentRun: 'Current payment run period',
  custom: 'Custom range',
} as const
export const PAYRUN_SNAPSHOT_EMPLOYMENT_NOTE = 'Employment type is taken on the last day of the period.'
export const PAYRUN_SNAPSHOT_NO_PAYMENT_RUN_MESSAGE = 'Payment runs are not set up yet. Set them in Settings → Payment runs and timesheets.'
export const PAYRUN_SNAPSHOT_CUSTOM_INVALID_MESSAGE = 'Choose a start and end date.'
export const PAYRUN_SNAPSHOT_EMPTY_MESSAGE = 'Nobody to show for this period.'
export const PAYRUN_SNAPSHOT_LEVEL_LABELS: Readonly<Record<PermissionLevel, string>> = {
  admin: 'Admin',
  manager: 'Manager',
  operative: 'Operative',
}
export const PAYRUN_SNAPSHOT_SUPER_ADMIN_LABEL = 'Admin (Super Admin)'

/**
 * Rulebook 1.53.0 §7: a person's user level as the Payrun Snapshot and the Weekly report Role column show it —
 * `permissionLevelOf` (Admin / Manager / Operative), the Super Admin "Admin (Super Admin)".
 */
export function userLevelLabel(person: Parameters<typeof permissionLevelOf>[0]): string {
  const level = permissionLevelOf(person)
  return level === 'admin' && isSuperAdminAccount(person as never) ? PAYRUN_SNAPSHOT_SUPER_ADMIN_LABEL : PAYRUN_SNAPSHOT_LEVEL_LABELS[level]
}
export const PAYRUN_SNAPSHOT_EMPLOYMENT_LABELS = { paye: 'PAYE', selfEmployed: 'Self-employed' } as const
export const PAYRUN_SNAPSHOT_PAYE_CELL = 'PAYE'
export const PAYRUN_SNAPSHOT_SELF_EMPLOYED_CELL = 'Self Employed'
/** 1.34.0: a ghost operative's Timesheet cell (grey, no link): they have no app login, so no timesheet. */
export const PAYRUN_SNAPSHOT_GHOST_CELL = 'No app login'
export const PAYRUN_SNAPSHOT_STATE_LABELS = {
  notStarted: 'Not started',
  submitted: 'Submitted',
  signed: 'Signed',
  returned: 'Returned',
  reportYes: 'Report generated: Yes',
  reportNo: 'Report generated: No',
  reportOutOfDate: 'Report generated: No (out of date)',
  noItems: 'No items',
} as const

// MARK: - Types

export type PayrunSnapshotPeriodKind = 'paye' | 'paymentRun' | 'custom'
export type PayrunSnapshotPeriod = { kind: PayrunSnapshotPeriodKind; start: string; end: string; label: string }

export type PayrunSnapshotTone = 'neutral' | 'good' | 'warn' | 'blocked'
export type PayrunSnapshotLinkKind = 'timesheet' | 'overtime' | 'expenses' | 'priceWork'
/**
 * 1.116.0: which page a link opens — `users` (User Timesheets / Users' Overtime, Expenses & Price Work, with `personId`)
 * or `mine` (the viewer's own My Timesheets / My Overtime, Expenses & Price Work).
 */
export type PayrunSnapshotLinkScope = 'users' | 'mine'
export type PayrunSnapshotLink = {
  kind: PayrunSnapshotLinkKind
  /** 1.116.0: `users` before a viewer is known (and for every link before 1.116.0). */
  scope: PayrunSnapshotLinkScope
  /** The id the destination opens: a `users` page's subject id as its list has it; the viewer's id for `mine`. */
  personId: string
  start: string
  end: string
  /**
   * 1.79.0: a Timesheet cell names the stored sheet it reports (the pay run's latest version, `…_rev{N}` for a revision),
   * so the page opens exactly that document even when it is filed under another id the person goes by. Missing when the
   * person has no stored sheet for that run.
   */
  documentId?: string
}
export type PayrunSnapshotCellState =
  | 'notStarted'
  | 'submitted'
  | 'signed'
  | 'returned'
  | 'reportYes'
  | 'reportNo'
  | 'reportOutOfDate'
  | 'itemsNoReport'
  | 'noItems'
  | 'notApplicable'
export type PayrunSnapshotCell = {
  state: PayrunSnapshotCellState
  label: string
  tone: PayrunSnapshotTone
  link: PayrunSnapshotLink | null
}

/** A roster row (a users document, as `rulebookPerson` gives it): ids, name, status, level flags, employment, line managers. */
export type PayrunSnapshotPerson = LeaveSelfBookUser & {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  name?: string | null
  displayName?: string | null
  passwordSet?: boolean | null
  isActive?: boolean | null
  employmentType?: string | null
  employmentTypeTransitionFrom?: string | null
  employmentTypeEffectiveAt?: unknown
  /** `employmentTypeNotChosen`: their type and the cells of a self-employed person then read "Not set". */
  employmentTypeNotChosen?: boolean | null
  formerUserIds?: ReadonlyArray<string> | null
  sameEmailUserIds?: ReadonlyArray<string> | null
  /** 1.34.0: a ghost operative (no app login): its Timesheet cell is grey "No app login". */
  ghost?: boolean | null
}

/** One self-employed timesheet document (`settings/timesheet_*`), as `parsePayrunSnapshotSheet` reads it. */
export type PayrunSnapshotSheet = {
  userId: string
  startDayKey: string
  endDayKey: string
  status: TimesheetStatusFields
  /**
   * Rulebook 1.47.0 §8: the sheet's `signedTimesheetBookingChanges` when the caller has the period's live bookings — a
   * reopened sheet reads Not started (back with the person) or Submitted (waiting for the line manager again). Missing =
   * as before 1.47.0.
   */
  bookingsChange?: {
    reopened?: boolean | null
    waitingFor?: 'person' | 'lineManager' | null
    /** 1.55.0 (J4): `changed` and `exported` — an exported sheet whose bookings changed makes a revision due. */
    changed?: boolean | null
    exported?: boolean | null
    /** 1.57.0: under J1 (`SNAPSHOT_GAP_REPORTS`) a gap-only change keeps the sheet's signed state here. */
    snapshotGapOnly?: boolean | null
    /** 1.57.0: late extras still wait for the line manager — kept even when the booking change is gap-only. */
    lateExtrasWaiting?: boolean | null
    /** 1.54.0 / 1.77.0: false when only late extras or changed signed price work wait (signed figures stand). */
    bookingsChanged?: boolean | null
    /** 1.103.0: the booking-change ids and pay signals (`timesheetPayChangeKeepsSignedFigures`). */
    changedBookingIds?: ReadonlyArray<string> | null
    addedBookingIds?: ReadonlyArray<string> | null
    removedBookingIds?: ReadonlyArray<string> | null
    snapshotGapBookingIds?: ReadonlyArray<string> | null
    payChangedBookingIds?: ReadonlyArray<string> | null
    payChangeMarked?: boolean | null
  } | null
  /** 1.55.0 §8: the stored document id, so an original and its revisions (`…_rev{N}`) count as one sheet. */
  documentId?: string | null
  /** 1.55.0 (review of #344): `timesheetVersionSignedOff` of the stored sheet (a self-signed sheet with its snapshot too). */
  signedOff?: boolean | null
  /** 1.90.0: a reviewer's draft revision (`timesheetRevisionIsDraft`) — it waits for the line manager, not the person. */
  revisionDraft?: boolean | null
  /** 1.201.0: `timesheetIsEmptyDraft`; missing = it is not known, and the run is waited for. */
  emptyDraft?: boolean | null
}

/** The request fields the Snapshot reads (`parseOvertimeRequestDocument`). */
export type PayrunSnapshotOvertimeRequest = { userId: string; rangeStart: string; rangeEnd: string; status: string }
/** The report fields the Snapshot reads (`parseOvertimeReportDocument`, plus the 1.33.0 out-of-date mark). */
export type PayrunSnapshotOvertimeReport = {
  userId: string
  rangeStart: string
  rangeEnd: string
  outOfDate?: boolean | null
  outOfDateAtMs?: number | null
  /** The saved lines (`parseOvertimeReportDocument`): compared with the live lines when `bookings` are passed. */
  lines?: OvertimeReportSnapshot['lines'] | null
}
/** The claim report fields the Snapshot reads (`parsePayeClaimReportDocument`). */
export type PayrunSnapshotClaimReport = { userId: string; kind: PayeClaimKind; rangeStart: string; rangeEnd: string }

export type PayrunSnapshotInput = {
  roster: ReadonlyArray<PayrunSnapshotPerson> | null | undefined
  /** The organisation document (or its `invoicing` map): the payment run window for self-employed timesheets. */
  organization: unknown
  period: { start: string; end: string } | null | undefined
  sheets?: ReadonlyArray<PayrunSnapshotSheet> | null
  overtimeRequests?: ReadonlyArray<PayrunSnapshotOvertimeRequest> | null
  overtimeReports?: ReadonlyArray<PayrunSnapshotOvertimeReport> | null
  payeClaimReports?: ReadonlyArray<PayrunSnapshotClaimReport> | null
  priceWork?: ReadonlyArray<PriceWorkItem> | null
  expenses?: ReadonlyArray<ExpenseItem> | null
  timeZone?: string | null
  /**
   * 1.33.0 (owner 6 Nov, reopen): the live overtime inputs. A saved report is never rewritten, so whether it is out of
   * date is worked out from the live lines of its range (`overtimeReportOutOfDate` over `payeOvertimeLines`, the rule
   * the person's Overtime page uses). Pass every booking of the organisation (labour and manager site bookings,
   * `OvertimeBookingInput`), every overtime review and the operatives rows. Without `bookings` only a stored
   * `outOfDate` / `outOfDateAtMs` mark counts.
   */
  bookings?: ReadonlyArray<OvertimeBookingInput> | null
  overtimeReviews?: ReadonlyArray<OvertimeReviewRecord> | null
  operatives?: ReadonlyArray<{ id?: string | null; email?: string | null }> | null
  /**
   * 1.116.0 (owner report 8 Dec): who is looking, as a roster person (the signed-in person's row with their own
   * employment type). Given (even null), a cell links only when its destination will show that person: the viewer's
   * own row opens their own page, anyone else only a person the destination lists (`overtimeUserSubjects`, and
   * `timesheetSubjectIds` for the Timesheet cell); otherwise the link is null. Missing = every non-red cell links to
   * the `users` page, as before 1.116.0.
   */
  viewer?: PayrunSnapshotPerson | null
  /**
   * 1.116.0: the people the viewer's User Timesheets opens — `userTimesheetSubjects` for this viewer, as each app
   * already builds its input for that screen. Missing or empty with a `viewer` = no Timesheet cell of another person
   * links.
   */
  timesheetSubjectIds?: ReadonlyArray<string> | null
}

export type PayrunSnapshotRow = {
  personId: string
  name: string
  level: PermissionLevel
  levelLabel: string
  employment: 'paye' | 'selfEmployed'
  employmentLabel: string
  /** Set when the employment type on the first day of the period differs ("Self-employed at the start of the period"). */
  employmentNote: string
  /** False for an inactive, pending or deleted person listed because of their records. */
  active: boolean
  cells: { timesheet: PayrunSnapshotCell; overtime: PayrunSnapshotCell; expenses: PayrunSnapshotCell; priceWork: PayrunSnapshotCell }
}

// MARK: - Helpers

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

function text(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function overlaps(range: { start: string; end: string }, start: string, end: string): boolean {
  if (!DAY_KEY.test(start)) return false
  const last = DAY_KEY.test(end) ? end : start
  return start <= range.end && last >= range.start
}

function rangeText(start: string, end: string): string {
  return `${formatPaymentRunDay(start)} – ${formatPaymentRunDay(end)}`
}

function invoicingOf(organization: unknown): Record<string, unknown> | null {
  const row = record(organization)
  if (!row) return null
  return record(row.invoicing) ?? ('paymentRunMode' in row || 'paymentRunDateRanges' in row ? row : null)
}

function cell(state: PayrunSnapshotCellState, label: string, tone: PayrunSnapshotTone, link: PayrunSnapshotLink | null): PayrunSnapshotCell {
  return { state, label, tone, link }
}

/**
 * 1.116.0 (owner report 8 Dec: "Report generated: No" opened a page saying "This person is not one you can see here").
 * Where a cell may link for this viewer, worked out once per Snapshot from the destinations' own rules: nothing new is
 * decided here. Null = no viewer given (links as before 1.116.0).
 */
type PayrunSnapshotLinkAccess = {
  /** Every id the viewer goes by (`personIdSet`). */
  self: ReadonlySet<string>
  /** `overtimeHubAccess(...).mine`: the viewer's own My Overtime, Expenses & Price Work opens. */
  ownOvertime: boolean
  viewerId: string
  /** `overtimeUserSubjects(viewer, roster)` by id key → the id as the Users' list has it. */
  overtimeSubjects: ReadonlyMap<string, string>
  /** `userTimesheetSubjects` ids (the caller's `timesheetSubjectIds`) by id key. */
  timesheetSubjects: ReadonlyMap<string, string>
}

function linkAccess(input: PayrunSnapshotInput, roster: ReadonlyArray<PayrunSnapshotPerson>): PayrunSnapshotLinkAccess | null | 'none' {
  if (input.viewer === undefined) return null
  const viewer = input.viewer
  if (!viewer || !text(viewer.id)) return 'none'
  const byKey = (ids: ReadonlyArray<string>) => new Map(ids.filter((id) => text(id)).map((id) => [idKey(id), text(id)] as const))
  return {
    self: new Set(personIdSet(viewer, roster as never).map(idKey)),
    ownOvertime: overtimeHubAccess({ viewer, roster: roster as never }).mine,
    viewerId: text(viewer.id),
    overtimeSubjects: byKey(overtimeUserSubjects(viewer, roster as never)),
    timesheetSubjects: byKey([...(input.timesheetSubjectIds ?? [])]),
  }
}

/**
 * A cell's link for this viewer: the viewer's own row → their own page (`mine`; overtime, expenses and price work only
 * with `ownOvertime`); another person → the `users` page under the id its list has them by (the row's own id first,
 * then any id the person goes by); a person the destination does not list → null (plain text).
 */
function linkForViewer(
  link: PayrunSnapshotLink | null,
  ids: ReadonlyArray<string>,
  access: PayrunSnapshotLinkAccess | null | 'none'
): PayrunSnapshotLink | null {
  if (!link || access === null) return link
  if (access === 'none') return null
  const keys = [link.personId, ...ids].map(idKey)
  if (keys.some((key) => access.self.has(key))) {
    if (link.kind !== 'timesheet' && !access.ownOvertime) return null
    return { ...link, scope: 'mine', personId: access.viewerId }
  }
  const subjects = link.kind === 'timesheet' ? access.timesheetSubjects : access.overtimeSubjects
  const key = keys.find((candidate) => subjects.has(candidate))
  return key ? { ...link, scope: 'users', personId: subjects.get(key) as string } : null
}

// MARK: - Periods

/**
 * The three choices of the period picker: the current PAYE payrun (null with `payeMessage` while no PAYE payday is
 * set), the current payment run (null with `paymentRunMessage` while the organisation has no invoicing settings), and
 * the custom range (built with `payrunSnapshotCustomPeriod`). `todayKey` is the organisation-zone day.
 */
export function payrunSnapshotPeriods(input: { organization: unknown; todayKey: string; timeZone?: string | null }): {
  paye: PayrunSnapshotPeriod | null
  payeMessage: string | null
  paymentRun: PayrunSnapshotPeriod | null
  paymentRunMessage: string | null
} {
  const zone = zoneOrLondon(input.timeZone)
  const run = payePayrunPeriod(input.organization, input.todayKey)
  const paye: PayrunSnapshotPeriod | null = run ? { kind: 'paye', start: run.start, end: run.end, label: payePayrunLabel(run) } : null
  let paymentRun: PayrunSnapshotPeriod | null = null
  const invoicing = invoicingOf(input.organization)
  if (invoicing && DAY_KEY.test(text(input.todayKey))) {
    // 1.204.0: the run the timesheets have today, so after a change of the payment runs from its first free day on.
    const settings = parseInvoicing(invoicing)
    const current = paymentRunHoldingDay({ dayKey: input.todayKey, invoicing: settings, timeZone: zone })
    const label = paymentRunLabel(current, paymentRunPayDate(settings, current, zone))
    paymentRun = { kind: 'paymentRun', start: current.startDayKey, end: current.endDayKey, label: `Payment run: ${label}` }
  }
  return {
    paye,
    payeMessage: paye ? null : PAYE_PAYDAY_NOT_SET_MESSAGE,
    paymentRun,
    paymentRunMessage: paymentRun ? null : PAYRUN_SNAPSHOT_NO_PAYMENT_RUN_MESSAGE,
  }
}

/** A custom range (the two days in order), or null when either is not a day key. */
export function payrunSnapshotCustomPeriod(start: unknown, end: unknown): PayrunSnapshotPeriod | null {
  const range = payeCustomRange(start, end)
  return range ? { kind: 'custom', start: range.start, end: range.end, label: `Custom: ${rangeText(range.start, range.end)}` } : null
}

// MARK: - Inputs

/**
 * Reads one `organizations/{orgId}/settings/{id}` document as a Snapshot timesheet (null for anything that is not a
 * `timesheet_*` document with a readable start): its person (`userId`), its pay run (`weekStartKey` / `weekStart`,
 * `weekEndKey` / `weekEnd`, organisation zone) and its sign-off fields (`parseTimesheetStatusFields`).
 */
export function parsePayrunSnapshotSheet(docId: string, data: Record<string, unknown> | null | undefined, timeZone?: string | null): PayrunSnapshotSheet | null {
  if (!text(docId).startsWith('timesheet_')) return null
  const row = record(data) ?? {}
  const userId = text(row.userId)
  const startKey = text(row.weekStartKey)
  const startDayKey = DAY_KEY.test(startKey) ? startKey : timesheetStoredStartDayKey(row.weekStart, timeZone)
  if (!userId || !DAY_KEY.test(startDayKey)) return null
  const endKey = text(row.weekEndKey)
  const endDayKey = DAY_KEY.test(endKey) ? endKey : timesheetStoredStartDayKey(row.weekEnd, timeZone)
  return { userId, startDayKey, endDayKey: DAY_KEY.test(endDayKey) ? endDayKey : '', status: parseTimesheetStatusFields(row), documentId: text(docId), signedOff: timesheetVersionSignedOff(row), ...(timesheetRevisionIsDraft(row) ? { revisionDraft: true } : {}), ...(timesheetIsEmptyDraft(text(docId), row) ? { emptyDraft: true } : {}) }
}

// MARK: - Rows

const TIMESHEET_ORDER = { notStarted: 0, submitted: 1, signed: 2 } as const
type TimesheetState = keyof typeof TIMESHEET_ORDER

/**
 * The payment runs of the person whose `sheets` these are that overlap the period, oldest first. 1.201.0: the runs their
 * sheets are stored for stand in place of a run of the settings with the same first day or over the same days
 * (`timesheetPaymentRunsInRange`), so no run is waited for that nobody can sign. No settings: the runs on sheets.
 */
function payRunsInPeriod(
  organization: unknown,
  period: { start: string; end: string },
  sheets: ReadonlyArray<PayrunSnapshotSheet>,
  timeZone: string
): Array<{ startDayKey: string; endDayKey: string }> {
  const storedRuns = sheets.flatMap(({ startDayKey, endDayKey }) => (endDayKey ? [{ startDayKey, endDayKey }] : []))
  const invoicing = invoicingOf(organization)
  if (!invoicing) {
    const runs = new Map(storedRuns.filter((run) => overlaps(period, run.startDayKey, run.endDayKey)).map((run) => [timesheetPeriodKey(run), run]))
    return [...runs.values()].sort((a, b) => a.startDayKey.localeCompare(b.startDayKey))
  }
  const settings = parseInvoicing(invoicing)
  return timesheetPaymentRunsInRange({
    range: { startDayKey: period.start, endDayKey: period.end },
    current: {
      paymentRunMode: settings.paymentRunMode,
      ranges: settings.paymentRunDateRanges,
      recurringRunStartDay: settings.recurringRunStartDay,
      recurringRunEndDay: settings.recurringRunEndDay,
    },
    historicalWindows: settings.paymentRunHistory,
    storedRuns,
    timeZone,
  })
}

function timesheetCell(
  person: PayrunSnapshotPerson,
  ids: ReadonlySet<string>,
  roster: ReadonlyArray<PayrunSnapshotPerson>,
  sheets: ReadonlyArray<PayrunSnapshotSheet>,
  runs: ReadonlyArray<{ startDayKey: string; endDayKey: string }>,
  period: { start: string; end: string },
  timeZone: string
): PayrunSnapshotCell {
  const theirs = sheets.filter((sheet) => ids.has(idKey(sheet.userId)))
  const lineManager = hasActiveLineManager(person, roster as never)
  // A self-signed person's own signature completes the sheet (§8): never "waiting for line manager".
  const selfSigned = timesheetSelfSigned(person as LeaveSelfBookUser)
  // 1.55.0: of an original and its revisions, the latest version. 1.204.0: a last day equal to the first is no last day
  // (older saves), so the sheet is that of the run that begins there.
  const candidates = theirs.map((sheet) => ({ startDayKey: sheet.startDayKey, endDayKey: sheet.endDayKey > sheet.startDayKey ? sheet.endDayKey : null, documentId: sheet.documentId ?? null }))
  const sheetOf = (run: { startDayKey: string; endDayKey: string }) => pickTimesheetRowForPeriod(candidates, run)
  const isSigned = (run: { startDayKey: string; endDayKey: string }) => ['signed', 'exported'].includes(timesheetListBucket(theirs[sheetOf(run)].status, lineManager))
  // 1.201.0: a run somebody only opened, whose days are all signed on other sheets, is not waited for.
  const waitedFor = runs.filter((run) => {
    const index = sheetOf(run)
    return index < 0 || !theirs[index].emptyDraft || !signedRunsHoldRun(run, theirs.filter((sheet) => sheet.endDayKey && isSigned(sheet)), timeZone)
  })
  const states = waitedFor.map((run) => {
    const index = sheetOf(run)
    // 1.57.0: a change that is only a snapshot gap keeps the signed state here (J1, `SNAPSHOT_GAP_REPORTS`).
    const reportChange = index < 0 ? null : signedTimesheetChangeForReports(theirs[index].bookingsChange)
    const bucket = index < 0 ? 'unsigned' : timesheetListBucket(theirs[index].status, lineManager, reportChange)
    let state: TimesheetState = bucket === 'signed' || bucket === 'exported' ? 'signed' : bucket === 'awaiting' ? 'submitted' : 'notStarted'
    // Owner decision 16 Nov (J4): a revision due or open is not signed — "Revision due" / "REV 1 waiting for signature".
    const sheet = index < 0 ? null : theirs[index]
    const revision = sheet
      ? timesheetRevisionReportState({
          revision: parseTimesheetRevisionDocId(sheet.documentId)?.revision ?? 0,
          exported: sheet.status.exportedAtMs != null,
          signedOff: sheet.signedOff ?? sheet.status.managerSignedAtMs != null,
          change: reportChange,
        })
      : null
    if (revision && revision.state !== 'none') state = revision.state === 'due' ? 'notStarted' : bucket === 'awaiting' ? 'submitted' : 'notStarted'
    // 1.77.0 (point 6, owner chose (a)): back with the person to sign again, or waiting for the line manager's approval.
    const personSigned = sheet ? sheet.status.operativeSignedAtMs != null : false
    const waiting = sheet
      ? timesheetReportWaiting(sheet.bookingsChange, { state: revision?.state ?? 'none', personSigned, draft: sheet.revisionDraft === true })
      : null
    // 1.79.0 (owner decision 24 Nov): an open revision says whose signature it waits for — the person's, or (once they
    // have signed) the line manager's counter-signature. A self-signed person who has signed waits for nobody's
    // signature: the plain "REV 1 waiting for signature" label stays (the snapshot is written with their signature).
    const revisionOpen = revision?.state === 'open'
    const revisionLabel = revisionOpen
      ? timesheetRevisionWaitingForLabel(
          parseTimesheetRevisionDocId(sheet?.documentId)?.revision ?? 0,
          sheet?.revisionDraft === true ? 'lineManager' : personSigned ? (selfSigned ? null : 'lineManager') : 'person',
          person.firstName || person.name || person.displayName
        )
      : revision?.label ?? ''
    const documentId = text(sheet?.documentId) || undefined
    return { run, state, revisionLabel, revisionOpen, waiting, documentId }
  })
  const link = (run?: { startDayKey: string; endDayKey: string }, documentId?: string): PayrunSnapshotLink => ({
    kind: 'timesheet',
    scope: 'users',
    personId: person.id,
    start: run?.startDayKey ?? period.start,
    end: run?.endDayKey ?? period.end,
    ...(documentId ? { documentId } : {}),
  })
  if (states.length === 0) return cell('notStarted', PAYRUN_SNAPSHOT_STATE_LABELS.notStarted, 'neutral', link())
  const least = states.reduce((a, b) => (TIMESHEET_ORDER[b.state] < TIMESHEET_ORDER[a.state] ? b : a))
  const tone: PayrunSnapshotTone = least.state === 'signed' ? 'good' : least.state === 'submitted' ? 'warn' : 'neutral'
  const signed = states.filter((entry) => entry.state === 'signed').length
  // An open revision's own label already names whose turn it is (1.79.0); the other runs still add their note.
  const others = states.filter((entry) => !entry.revisionOpen)
  const waitingLabel = others.some((entry) => entry.waiting === 'person')
    ? TIMESHEET_REPORT_AWAITING_RESIGN_LABEL
    : others.some((entry) => entry.waiting === 'lineManager')
      ? TIMESHEET_SNAPSHOT_AWAITING_APPROVAL_LABEL
      : ''
  // 1.98.0 (owner decision 1 Dec, item 3): a waiting label replaces the bucket word; a revision's own label stays.
  const counts = states.length > 1 ? ` · ${signed} of ${states.length} signed` : ''
  const label = least.revisionLabel
    ? `${least.revisionLabel}${counts}${waitingLabel ? ` · ${waitingLabel}` : ''}`
    : `${waitingLabel || PAYRUN_SNAPSHOT_STATE_LABELS[least.state]}${counts}`
  return cell(least.state, label, tone, link(least.run, least.documentId))
}

/** A request the line manager has returned. 1.33.0 Return writes `approved` (the plan's name); `returned` is read the same. */
function requestReturned(status: string): boolean {
  const value = text(status).toLowerCase()
  return value === 'approved' || value === 'returned'
}

/** A request waiting for the line manager (`pending`, the plan's "Submitted"). Withdrawn requests are ignored. */
function requestWaiting(status: string): boolean {
  const value = text(status).toLowerCase()
  return value === 'pending' || value === 'submitted'
}

function overtimeCell(
  person: PayrunSnapshotPerson,
  ids: ReadonlySet<string>,
  roster: ReadonlyArray<PayrunSnapshotPerson>,
  requests: ReadonlyArray<PayrunSnapshotOvertimeRequest>,
  reports: ReadonlyArray<PayrunSnapshotOvertimeReport>,
  period: { start: string; end: string },
  reportOutOfDate: (report: PayrunSnapshotOvertimeReport) => boolean
): PayrunSnapshotCell {
  const link: PayrunSnapshotLink = { kind: 'overtime', scope: 'users', personId: person.id, start: period.start, end: period.end }
  if (hasActiveLineManager(person, roster as never)) {
    const theirs = requests.filter((request) => ids.has(idKey(request.userId)) && overlaps(period, request.rangeStart, request.rangeEnd))
    if (theirs.some((request) => requestWaiting(request.status))) return cell('submitted', PAYRUN_SNAPSHOT_STATE_LABELS.submitted, 'warn', link)
    if (theirs.some((request) => requestReturned(request.status))) return cell('returned', PAYRUN_SNAPSHOT_STATE_LABELS.returned, 'good', link)
    return cell('notStarted', PAYRUN_SNAPSHOT_STATE_LABELS.notStarted, 'neutral', link)
  }
  const theirs = reports.filter((report) => ids.has(idKey(report.userId)) && overlaps(period, report.rangeStart, report.rangeEnd))
  if (theirs.some((report) => !reportOutOfDate(report))) return cell('reportYes', PAYRUN_SNAPSHOT_STATE_LABELS.reportYes, 'good', link)
  if (theirs.length > 0) return cell('reportOutOfDate', PAYRUN_SNAPSHOT_STATE_LABELS.reportOutOfDate, 'warn', link)
  return cell('reportNo', PAYRUN_SNAPSHOT_STATE_LABELS.reportNo, 'neutral', link)
}

/**
 * 1.33.0: whether a saved overtime report is out of date — a stored mark, or (when the caller passes `bookings`) its
 * live lines no longer match it (`overtimeReportOutOfDate`): a line reopened, changed or waiting again since it was
 * generated. Declined lines (0h, "Declined by {name}") and deleted lines count as finished, so a report that lists them
 * stays up to date while nothing changes.
 */
function overtimeSnapshotReportOutOfDate(
  report: PayrunSnapshotOvertimeReport,
  person: PayrunSnapshotPerson,
  roster: ReadonlyArray<PayrunSnapshotPerson>,
  input: PayrunSnapshotInput,
  timeZone: string
): boolean {
  if (overtimeReportIsOutOfDate(report)) return true
  if (!input.bookings) return false
  const personIds = overtimePersonIds({ person, roster: roster as never, operatives: input.operatives ?? [] })
  const lines = payeOvertimeLines({
    personIds,
    bookings: input.bookings,
    organization: input.organization as OvertimeOrganization,
    timeZone,
    range: { start: report.rangeStart, end: report.rangeEnd },
    reviews: input.overtimeReviews ?? [],
    requests: (input.overtimeRequests ?? []) as ReadonlyArray<OvertimeRequestRecord>,
  })
  return overtimeReportOutOfDate({ report: { lines: report.lines ?? [] }, lines })
}

function claimCell(
  kind: PayeClaimKind,
  person: PayrunSnapshotPerson,
  ids: ReadonlySet<string>,
  reports: ReadonlyArray<PayrunSnapshotClaimReport>,
  items: ReadonlyArray<PriceWorkItem | ExpenseItem>,
  period: { start: string; end: string }
): PayrunSnapshotCell {
  const link: PayrunSnapshotLink = { kind: kind === 'expense' ? 'expenses' : 'priceWork', scope: 'users', personId: person.id, start: period.start, end: period.end }
  if (reports.some((report) => report.kind === kind && ids.has(idKey(report.userId)) && overlaps(period, report.rangeStart, report.rangeEnd))) {
    return cell('reportYes', PAYRUN_SNAPSHOT_STATE_LABELS.reportYes, 'good', link)
  }
  const count = payeClaimsInRange(
    items.filter((item) => item.kind === kind && ids.has(idKey(item.userId))),
    period
  ).length
  if (count === 0) return cell('noItems', PAYRUN_SNAPSHOT_STATE_LABELS.noItems, 'neutral', link)
  return cell('itemsNoReport', `${count} ${count === 1 ? 'item' : 'items'}, no report`, 'warn', link)
}

/** Whether a person has any record in the period (an inactive, pending or deleted person is listed only then). */
function hasRecords(ids: ReadonlySet<string>, input: PayrunSnapshotInput, period: { start: string; end: string }): boolean {
  const mine = (userId: string) => ids.has(idKey(userId))
  return (
    (input.sheets ?? []).some((sheet) => mine(sheet.userId) && overlaps(period, sheet.startDayKey, sheet.endDayKey)) ||
    (input.overtimeRequests ?? []).some((row) => mine(row.userId) && text(row.status).toLowerCase() !== 'withdrawn' && overlaps(period, row.rangeStart, row.rangeEnd)) ||
    (input.overtimeReports ?? []).some((row) => mine(row.userId) && overlaps(period, row.rangeStart, row.rangeEnd)) ||
    (input.payeClaimReports ?? []).some((row) => mine(row.userId) && overlaps(period, row.rangeStart, row.rangeEnd)) ||
    payeClaimsInRange([...(input.priceWork ?? []), ...(input.expenses ?? [])].filter((item) => mine(item.userId)), period).length > 0
  )
}

function rosterActive(person: PayrunSnapshotPerson): boolean {
  return !isAnonymisedDeletedProfile(person) && rosterSegment(person) === 'active'
}

/**
 * The Snapshot's rows for one period, sorted by name. See the file header for every column. Records are matched to a
 * person through every id they go by (`personIdSet` over the roster).
 */
export function payrunSnapshotRows(input: PayrunSnapshotInput): PayrunSnapshotRow[] {
  const period = input.period ? payeCustomRange(input.period.start, input.period.end) : null
  if (!period) return []
  const zone = zoneOrLondon(input.timeZone)
  const roster = (input.roster ?? []).filter((person) => person && text(person.id))
  // Active rows first, so a person with several documents is shown under their live one.
  const ordered = [...roster].sort((a, b) => Number(rosterActive(b)) - Number(rosterActive(a)))
  const used = new Set<string>()
  const sheets = input.sheets ?? []
  // 1.116.0: a cell links only where its destination shows that person (worked out once, from the viewer).
  const access = linkAccess(input, roster)
  const out: PayrunSnapshotRow[] = []
  for (const person of ordered) {
    if (used.has(idKey(person.id))) continue
    const idList = personIdSet(person, roster as never)
    const ids = new Set(idList.map(idKey))
    // Same-person rows (aliases, same email) are this row.
    for (const member of roster) if (ids.has(idKey(member.id))) used.add(idKey(member.id))
    const active = roster.some((member) => ids.has(idKey(member.id)) && rosterActive(member))
    if (!active && !hasRecords(ids, input, period)) continue
    const paye = weeklyReportPayeDay(person as never, period.end, zone)
    const payeAtStart = weeklyReportPayeDay(person as never, period.start, zone)
    const level = permissionLevelOf(person)
    const levelLabel = userLevelLabel(person)
    const theirSheets = sheets.filter((sheet) => ids.has(idKey(sheet.userId)))
    const notChosen = !paye && person.employmentTypeNotChosen === true
    const selfEmployedCell = notChosen ? EMPLOYMENT_TYPE_NOT_SET_LABEL : PAYRUN_SNAPSHOT_SELF_EMPLOYED_CELL
    const blocked = (label: string): PayrunSnapshotCell => cell('notApplicable', label, 'blocked', null)
    const built = paye
      ? {
          timesheet: blocked(PAYRUN_SNAPSHOT_PAYE_CELL),
          overtime: overtimeCell(person, ids, roster, input.overtimeRequests ?? [], input.overtimeReports ?? [], period, (report) =>
            overtimeSnapshotReportOutOfDate(report, person, roster, input, zone)
          ),
          expenses: claimCell('expense', person, ids, input.payeClaimReports ?? [], input.expenses ?? [], period),
          priceWork: claimCell('priceWork', person, ids, input.payeClaimReports ?? [], input.priceWork ?? [], period),
        }
      : {
          timesheet: isGhostUser(person)
            ? cell('notApplicable', PAYRUN_SNAPSHOT_GHOST_CELL, 'neutral', null)
            : timesheetCell(person, ids, roster, theirSheets, payRunsInPeriod(input.organization, period, theirSheets, zone), period, zone),
          overtime: blocked(selfEmployedCell),
          expenses: blocked(selfEmployedCell),
          priceWork: blocked(selfEmployedCell),
        }
    const viewed = (value: PayrunSnapshotCell): PayrunSnapshotCell => ({ ...value, link: linkForViewer(value.link, idList, access) })
    const cells = { timesheet: viewed(built.timesheet), overtime: viewed(built.overtime), expenses: viewed(built.expenses), priceWork: viewed(built.priceWork) }
    out.push({
      personId: text(person.id),
      name: rosterPersonName(person) || text(person.email) || 'Unknown person',
      level,
      levelLabel,
      employment: paye ? 'paye' : 'selfEmployed',
      employmentLabel: paye ? PAYRUN_SNAPSHOT_EMPLOYMENT_LABELS.paye : notChosen ? EMPLOYMENT_TYPE_NOT_SET_LABEL : PAYRUN_SNAPSHOT_EMPLOYMENT_LABELS.selfEmployed,
      employmentNote:
        paye === payeAtStart ? '' : `${payeAtStart ? PAYRUN_SNAPSHOT_EMPLOYMENT_LABELS.paye : PAYRUN_SNAPSHOT_EMPLOYMENT_LABELS.selfEmployed} at the start of the period`,
      active,
      cells,
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.personId.localeCompare(b.personId))
}
