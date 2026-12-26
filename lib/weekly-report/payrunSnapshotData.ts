/**
 * Rulebook 1.33.0 §7: the Payrun Snapshot (Weekly report, admins only — `canOpenWeeklyReport`) on web. Every rule is
 * `payrunSnapshotRows` / `payrunSnapshotPeriods` in `@/lib/canonical`; this file maps what `loadPayrunSnapshot.ts` read
 * to the rulebook's inputs and turns a cell's link into a web route.
 */
import type { PayrunSnapshotLoaded } from '@/lib/weekly-report/loadPayrunSnapshot'
import {
  payrunSnapshotRows,
  payrunSnapshotSheetWithChange,
  type OvertimeBookingInput,
  type PayrunSnapshotLink,
  type PayrunSnapshotPerson,
  type PayrunSnapshotRow,
  type PayrunSnapshotSheet,
  type TimesheetReportChange,
} from '@/lib/canonical'
import { rulebookPerson } from '@/lib/staff/rulebookPeople'
import { overtimeHref } from '@/components/overtime/overtimeUi'
import { timesheetsMineHref, timesheetsTeamHref } from '@/lib/timesheets/timesheetRoutes'
import { userTimesheetSubjectIds } from '@/lib/permissions'
import { typeNotChosen } from '@/lib/pay/organizationPayUser'
import type { User } from '@/types'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'

/** The web `User` as the Snapshot reads it: the rulebook person plus the name and effective-dated employment fields. */
export function payrunSnapshotPerson(user: User, users: ReadonlyArray<User>, organizationId: string | null = null): PayrunSnapshotPerson {
  return {
    ...rulebookPerson(user, users),
    firstName: user.firstName ?? null,
    surname: user.surname ?? null,
    passwordSet: typeof user.passwordSet === 'boolean' ? user.passwordSet : null,
    isActive: typeof user.isActive === 'boolean' ? user.isActive : null,
    employmentType: user.employmentType ?? null,
    employmentTypeTransitionFrom: user.employmentTypeTransitionFrom ?? null,
    employmentTypeEffectiveAt: user.employmentTypeEffectiveAt ?? null,
    employmentTypeNotChosen: typeNotChosen(organizationId, user),
  } as PayrunSnapshotPerson
}

/** The rows for one period (`payrunSnapshotRows`). */
export function payrunSnapshotRowsFor(input: {
  loaded: PayrunSnapshotLoaded
  users: ReadonlyArray<User>
  organization: unknown
  /** The open company: whose own company is another one (`employmentTypeNotChosen`). */
  organizationId?: string | null
  period: { start: string; end: string }
  timeZone: string
  /** Every booking of the company as overtime inputs (`overtimeBookingInputs`), for the reports' out-of-date check. */
  bookings: ReadonlyArray<OvertimeBookingInput> | null
  operatives: ReadonlyArray<{ id: string; email?: string | null }>
  /**
   * Rulebook 1.47.0 (review #325 item 3): a sheet's `signedTimesheetBookingChanges` (null when it cannot be read —
   * bookings not loaded for its pay run). Missing = as before 1.47.0.
   */
  /**
   * Rulebook 1.116.0: the signed-in person (their own pay applied, as the Overtime page reads them). A cell links only
   * where its page shows that person (`payrunSnapshotRows` `viewer`); missing = no links.
   */
  viewer?: User | null
  bookingsChange?: (
    sheet: PayrunSnapshotSheet & { draft?: TimesheetDraft }
  ) => (TimesheetReportChange & { reopened: boolean; waitingFor: 'person' | 'lineManager' | null }) | null
}): PayrunSnapshotRow[] {
  const list = input.users.filter((user) => user && user.id)
  const sheets = input.loaded.sheets.map((row) => payrunSnapshotSheetWithChange(row, input.bookingsChange?.(row)))
  return payrunSnapshotRows({
    ...input.loaded,
    sheets,
    roster: list.map((user) => payrunSnapshotPerson(user, list, input.organizationId)),
    organization: input.organization,
    period: input.period,
    timeZone: input.timeZone,
    bookings: input.bookings,
    operatives: input.operatives,
    // Rulebook 1.116.0: the destinations' own lists — Users' Overtime (`overtimeUserSubjects`, inside the rulebook) and
    // User Timesheets (`userTimesheetSubjects`, the ids the team page opens).
    viewer: input.viewer ? payrunSnapshotPerson(input.viewer, list) : null,
    timesheetSubjectIds: input.viewer ? userTimesheetSubjectIds(input.viewer, list as Array<NonNullable<User>>) : [],
  })
}

/**
 * Where a cell opens on web: the person's timesheet for that pay run, or Users' Overtime / Expenses / Price work; the
 * viewer's own row (rulebook 1.116.0 `scope: 'mine'`) opens My Timesheets / My Overtime, Expenses & Price Work. A cell
 * whose link is null is plain text (the rulebook decided its page would not show that person).
 */
export function payrunSnapshotHref(link: PayrunSnapshotLink): string {
  const mine = link.scope === 'mine'
  if (link.kind === 'timesheet') {
    if (mine) return timesheetsMineHref(link.start, link.end)
    // Rulebook 1.79.0: the cell names the stored sheet it reports (`link.documentId`), so the page opens that version.
    return timesheetsTeamHref({ user: link.personId, period: link.start, periodEnd: link.end, doc: link.documentId || null })
  }
  const section = link.kind === 'overtime' ? 'overtime' : link.kind === 'expenses' ? 'expenses' : 'priceWork'
  if (mine) return overtimeHref({ scope: 'mine', section, range: 'custom', start: link.start, end: link.end })
  return overtimeHref({ scope: 'users', user: link.personId, section, range: 'custom', start: link.start, end: link.end })
}
