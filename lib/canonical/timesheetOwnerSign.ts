/**
 * The person signing their own timesheet, and what takes a signature off again (rulebook §8, Android launch P490, P491
 * and P493). Moved from web (`TimesheetPeriodPage` `handleOperativeSign`, `applySelfApprovalIfNoLineManager`,
 * `clearSignatures`, `persist` and `applyWeeklyReportOverride`).
 *
 * Every function takes the sheet as an app holds it while editing (`TimesheetSheetInput`: web's `TimesheetDraft` field
 * names; a `…Ms` name of `parseTimesheetStatusFields` is followed when the sheet has it) and gives a sheet of the same
 * shape back. That sheet is the `next` of `timesheetSavePlan`; nothing here writes. Instants come out as epoch ms.
 */
import { timesheetOwnerTouchedEntries } from './priceWorkJobNumber'
import {
  parseTimesheetEntryReviews,
  timesheetEntryDeclinedWaiting,
  timesheetEntryDecision,
  timesheetEntryEffectiveAmount,
  type TimesheetEntryDecision,
  type TimesheetFingerprintKind,
} from './timesheetEntryReviews'
import { signedTimesheetBookingRecord, type SignedTimesheetBookingDocument, type SignedTimesheetLine } from './timesheetBookingChanges'
import { statusFieldsOf } from './timesheetPayrollLines'
import { normalizeDocumentId } from './scheduleSources'
import {
  isTimesheetFullySigned,
  resolveTimesheetExportedAtMs,
  timesheetRequiresManagerCounterSign,
  timesheetTimestampMs,
} from './timesheetPeriod'
import { timesheetOwnerCanAddExtras, timesheetSheetIsRevision, type TimesheetExtrasSheet } from './timesheetSnapshot'

type Sheet = Record<string, unknown>

/** What the person's signature stores: gone together, so an old booking record never outlives its signature. */
export const TIMESHEET_PERSON_SIGNATURE_FIELDS = [
  'operativeSignedAt',
  'operativeSignedByName',
  'operativeSignatureImageBase64',
  'operativeSignedBookings',
  'operativeSignedBookingsAt',
  'operativeSignedBookingsSignedAt',
] as const

/** What a line manager's sign-off stores on the sheet (the export stamp is not part of it: `exportedAt`). */
export const TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS = [
  'managerSignedAt',
  'managerSignedByName',
  'managerSignedByUserId',
  'managerSignatureImageBase64',
  'approvedAt',
  'approvedByName',
] as const

const MANAGER_SIGNATURE_VALUES = TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS.slice(0, 4)

/** `keys` as null, and each one's `…Ms` name when the sheet has it (an app reads either, first one present). */
function cleared(sheet: Sheet, keys: ReadonlyArray<string>): Sheet {
  const out: Sheet = {}
  for (const key of keys) {
    out[key] = null
    if (`${key}Ms` in sheet) out[`${key}Ms`] = null
  }
  return out
}

/** A signing or export time under either name, as epoch ms. */
const at = (sheet: Sheet | null | undefined, key: string): number | null =>
  timesheetTimestampMs(sheet?.[key]) ?? timesheetTimestampMs(sheet?.[`${key}Ms`])

export const timesheetPersonSigned = (sheet: Record<string, unknown> | null | undefined): boolean => at(sheet, 'operativeSignedAt') != null

/** The line manager has signed: `managerSignedAt`, or the older `approvedAt`, as the security rules read it. */
export const timesheetLineManagerSigned = (sheet: Record<string, unknown> | null | undefined): boolean =>
  at(sheet, 'managerSignedAt') != null || at(sheet, 'approvedAt') != null

/**
 * Exported, so no signature on the sheet moves again: `resolveTimesheetExportedAtMs`, the test the security rules' freeze
 * uses (1.54.1). An `exportedAt` an older web build left within a minute of `invoiceGeneratedAt` is not an export: give the
 * stored sheet as it is, or the time already read that way (`exportedAt` / `exportedAtMs` null). `exportedAtStored` alone
 * says only that something is stored there, so it is not asked.
 */
export const timesheetSignaturesFrozen = (sheet: Record<string, unknown> | null | undefined): boolean =>
  sheet != null &&
  (resolveTimesheetExportedAtMs(sheet) != null ||
    resolveTimesheetExportedAtMs({ exportedAt: sheet.exportedAtMs, invoiceGeneratedAt: sheet.invoiceGeneratedAt }) != null)

/**
 * A self-signed person's own signature completes the sheet, so a line manager's signature left on it (they had one when
 * it was signed off) does not stand beside theirs. Anyone else's sheet, and one they have not signed, is given back as
 * it is.
 */
export function timesheetSelfApproved<T extends Record<string, unknown>>(sheet: T, input: { selfSigned: boolean }): T {
  if (!input.selfSigned || !timesheetPersonSigned(sheet)) return sheet
  const older = ['approvedAt', 'approvedByName'].filter((key) => sheet[key] || sheet[`${key}Ms`])
  if (!MANAGER_SIGNATURE_VALUES.some((key) => sheet[key] || sheet[`${key}Ms`]) && older.length === 0) return sheet
  return { ...sheet, ...cleared(sheet, [...MANAGER_SIGNATURE_VALUES, ...older]) }
}

/**
 * P490: the sheet the person's signature saves, for `timesheetSavePlan` `next`. Their name, picture and signing time;
 * the bookings they signed (`signedTimesheetBookingRecord` of the live payroll lines and booking documents), whose own
 * time is the server's (`operativeSignedBookingsAtPending`: the plan names it in `serverTimestampFields`) and which is
 * tied to this signature by `operativeSignedBookingsSignedAt`; then `timesheetSelfApproved`. Everything else on the
 * sheet stays: a line manager's signature on a changed sheet is replaced by their own next one, never cleared here.
 */
export function timesheetOwnerSignNext<T extends Record<string, unknown>>(input: {
  sheet: T
  /** Epoch ms. */
  signedAtMs: number
  signedByName: string
  signatureImageBase64: string
  liveLines: ReadonlyArray<SignedTimesheetLine | null | undefined> | null | undefined
  liveBookings?: ReadonlyArray<SignedTimesheetBookingDocument | null | undefined> | null
  /** `timesheetSelfSigned` for the person. */
  selfSigned: boolean
}): T {
  const { sheet } = input
  return timesheetSelfApproved(
    {
      ...sheet,
      operativeSignedAt: input.signedAtMs,
      ...('operativeSignedAtMs' in sheet ? { operativeSignedAtMs: input.signedAtMs } : {}),
      operativeSignedByName: input.signedByName,
      operativeSignatureImageBase64: input.signatureImageBase64,
      operativeSignedBookings: signedTimesheetBookingRecord(input.liveLines, input.liveBookings),
      operativeSignedBookingsAt: null,
      operativeSignedBookingsAtPending: true,
      operativeSignedBookingsSignedAt: input.signedAtMs,
    },
    { selfSigned: input.selfSigned }
  )
}

/** The person's signature taken off, and nothing else. */
function withoutPersonSignature<T extends Record<string, unknown>>(sheet: T): T {
  return { ...sheet, ...cleared(sheet, TIMESHEET_PERSON_SIGNATURE_FIELDS), operativeSignedBookingsAtPending: false }
}

/**
 * P493: the sheet with every signature cleared: the person's and its booking record, the line manager's (`approvedAt`
 * and the approver's name included) and the signed copy. **Every decision a line manager made stays** — on labour lines
 * (`payrollLineReviews`), on entries (`extraEntryReviews`) and, on an older sheet, inside the entry itself — because no
 * owner's save may write or remove one: clearing them here would pay a declined line on this screen and not after the next
 * read. One reading changes with the signature, here exactly as on the next read (`timesheetEntryDecision`): on an older
 * sheet with no review map, a decision inside an entry that raises its amount counted only while the line manager's
 * signature stood, so the entry goes back to its own amount. The export time goes from this copy of the sheet too, but no owner's save ever writes it
 * (`timesheetOwnerWriteFields`), and an exported sheet is never cleared (`timesheetSignaturesFrozen`).
 */
export function timesheetClearedSignatures<T extends Record<string, unknown>>(sheet: T): T {
  const out: T = {
    ...withoutPersonSignature(sheet),
    ...cleared(sheet, [...TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'exportedAt']),
    weeklyReportOverride: null,
  }
  if (parseTimesheetEntryReviews(sheet) != null) return out
  const reread = (key: string, kind: TimesheetFingerprintKind): Sheet => {
    if (!Array.isArray(sheet[key])) return {}
    return {
      [key]: (sheet[key] as unknown[]).map((row) => {
        if (!row || typeof row !== 'object' || (row as Sheet).managerDecision == null) return row
        const { managerDecision, managerRevisedAmount, amount } = row as { managerDecision: TimesheetEntryDecision; managerRevisedAmount?: number | null; amount: number }
        const read = timesheetEntryDecision(out, row as Sheet, kind)
        const pays = timesheetEntryEffectiveAmount(managerDecision, managerRevisedAmount, amount)
        return pays === timesheetEntryEffectiveAmount(read.decision, read.revisedAmount, amount)
          ? row
          : { ...row, managerDecision: read.decision, managerRevisedAmount: read.revisedAmount }
      }),
    }
  }
  return { ...out, ...reread('priceWorkEntries', 'priceWork'), ...reread('expenseEntries', 'expense') }
}

// MARK: - Changing price work or an expense after signing

/** Shown before the person adds, changes or deletes price work or an expense on a sheet that carries a signature. */
export const TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE =
  'Adding, changing or deleting price work or an expense removes the signature from this timesheet. You will need to sign it again.'

/** Shown after such a change took off a signature this screen had not shown: they signed on another device (`signatureRemoved`). */
export const TIMESHEET_SIGNATURE_REMOVED_MESSAGE =
  'Your change is saved. You had signed this timesheet on another device, so that signature was removed. Please sign it again.'

/**
 * That sentence when the person's next price work or expense change would take a signature off, else null: a signed
 * sheet (theirs, or for a self-signed person an older line manager's) that is not exported and whose entries they may
 * still change (`timesheetOwnerCanAddExtras`). Late extras never take a signature off (1.54.0).
 */
export function timesheetEntryChangeWarning(sheet: Record<string, unknown> | null | undefined, input: { selfSigned: boolean }): string | null {
  if (!sheet || timesheetSignaturesFrozen(sheet)) return null
  if (!timesheetOwnerCanAddExtras(sheet as TimesheetExtrasSheet, { selfSigned: input.selfSigned }).allowed) return null
  const signed = timesheetPersonSigned(sheet) || (input.selfSigned && timesheetLineManagerSigned(sheet))
  return signed ? TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE : null
}

/** Whether price work or an expense was added, deleted, or changed in one of the person's own fields. */
export function timesheetOwnerEntriesChanged(before: Record<string, unknown> | null | undefined, next: Record<string, unknown>): boolean {
  const rows = (sheet: Sheet | null | undefined, key: string) => (Array.isArray(sheet?.[key]) ? (sheet![key] as unknown[]) : [])
  return ([['priceWorkEntries', 'priceWork'], ['expenseEntries', 'expense']] as const).some(([key, kind]) => {
    const old = rows(before, key)
    const now = rows(next, key)
    return old.length !== now.length || timesheetOwnerTouchedEntries(old, now, kind).length > 0 || timesheetOwnerTouchedEntries(now, old, kind).length > 0
  })
}

const ENTRY_LISTS = [['priceWorkEntries', 'priceWork'], ['expenseEntries', 'expense']] as const

const pendingAtNothing = { managerDecision: 'pending', managerRevisedAmount: 0 } as const

/** An entry with its dates under the stored names, whichever the app holds (`dateMs` / `startMs` / `endMs`). */
const withDates = (row: Sheet): Sheet => ({ ...row, date: row.date ?? row.dateMs, startDate: row.startDate ?? row.startMs, endDate: row.endDate ?? row.endMs })

/**
 * T10 (1.167.0, owner 24 Dec): a declined price work or expense entry stays at 0 when the person changes it, its title
 * alone included, and waits for a review (`timesheetEntryDeclinedWaiting`). `before` is the sheet the entries were
 * changed from, its decisions as read; `sheet` the same sheet after the change. A changed entry that `before` had
 * declined (or already waiting) is given that state, one that is as it was keeps the decision it had, and no other entry is
 * touched: a new one is new. The same sheet comes back when nothing about it changes.
 */
export function timesheetKeepDeclinedEntries<T extends Record<string, unknown>>(before: Record<string, unknown> | null | undefined, sheet: T): T {
  const out: Sheet = {}
  for (const [key, kind] of ENTRY_LISTS) {
    if (!Array.isArray(sheet[key]) || !Array.isArray(before?.[key])) continue
    const old = new Map<string, Sheet>()
    for (const row of before![key] as Sheet[]) {
      const id = normalizeDocumentId(row?.id)
      if (id && !old.has(id) && (row.managerDecision === 'declined' || timesheetEntryDeclinedWaiting(row))) old.set(id, row)
    }
    if (old.size === 0) continue
    let moved = false
    const rows = (sheet[key] as Sheet[]).map((row) => {
      const was = old.get(normalizeDocumentId(row?.id))
      if (!was) return row
      const { managerDecision, managerRevisedAmount } =
        timesheetOwnerTouchedEntries([withDates(was)], [withDates(row)], kind).length > 0
          ? pendingAtNothing
          : { managerDecision: was.managerDecision, managerRevisedAmount: was.managerRevisedAmount ?? null }
      if (row.managerDecision === managerDecision && (row.managerRevisedAmount ?? null) === managerRevisedAmount) return row
      moved = true
      return { ...row, managerDecision, managerRevisedAmount }
    })
    if (moved) out[key] = rows
  }
  return Object.keys(out).length > 0 ? { ...sheet, ...out } : sheet
}

/**
 * Owner decision 23 Dec: the sheet after the person changed its price work or expenses (`sheet`; `before` as it was).
 * On a signed sheet their signature goes and they sign again:
 * - with a line manager to counter-sign, only their own signature goes. Decisions the line manager already made on other
 *   entries stay as they are;
 * - a self-signed person: every signature goes (`timesheetClearedSignatures`), an older line manager's included.
 * An entry a line manager declined stays at 0 and waits for a review when the person changes it, signed or not
 * (`timesheetKeepDeclinedEntries`, 1.167.0).
 * The signatures are unchanged when nothing changed, nobody had signed, the sheet is exported or a revision (its entries are closed), or a
 * line manager who counter-signs has signed it (closed too; late extras are separate). `timesheetSavePlan` applies the same rule to what
 * it writes; an app calls this for the copy it goes on showing.
 */
export function timesheetOwnerEntriesNext<T extends Record<string, unknown>>(input: {
  before: Record<string, unknown> | null | undefined
  sheet: T
  selfSigned: boolean
  /** The caller already compared the entries (`timesheetOwnerEntriesChanged`). */
  entriesChanged?: boolean
}): { sheet: T; signatureRemoved: boolean } {
  const { before, selfSigned } = input
  if (timesheetSignaturesFrozen(input.sheet) || timesheetSignaturesFrozen(before) || timesheetSheetIsRevision(input.sheet)) {
    return { sheet: input.sheet, signatureRemoved: false }
  }
  const sheet = timesheetKeepDeclinedEntries(before, input.sheet)
  const kept = { sheet, signatureRemoved: false }
  const managerSigned = timesheetLineManagerSigned(sheet) || timesheetLineManagerSigned(before)
  if (managerSigned && !selfSigned) return kept
  if (!timesheetPersonSigned(sheet) && !timesheetPersonSigned(before) && !managerSigned) return kept
  if (!(input.entriesChanged ?? timesheetOwnerEntriesChanged(before, sheet))) return kept
  return { sheet: selfSigned ? timesheetClearedSignatures(sheet) : withoutPersonSignature(sheet), signatureRemoved: true }
}

// MARK: - The signed copy

export type TimesheetSnapshotAction = 'save' | 'ownerSign' | 'counterSign'

/**
 * P491: what a save asks `timesheetSignedSnapshot` for, once `sheet` is the one being saved (its new signature on it).
 * - `rebuildSnapshot`: the signature that completes a sheet reopened by a booking change (`bookingsReopened`) builds the
 *   copy afresh: the line manager's, or a self-signed person's own.
 * - `refreshSignedMoney`: only that completing signature takes the price work and expenses again. A plain save never does.
 * - `collectLines`: whether the live labour lines are needed. When false, pass no lines.
 *
 * Then `timesheetSignedSnapshot`: null means the sheet is not fully signed, and the save CLEARS a stored copy
 * (`weeklyReportOverride: null`); `unchanged` means keep the stored copy as it is.
 */
export function timesheetSnapshotStep(input: {
  sheet: Record<string, unknown>
  action: TimesheetSnapshotAction
  /** `signedTimesheetBookingChanges` said the sheet had to be signed again (`reopened`). */
  bookingsReopened: boolean
  selfSigned: boolean
  /** Worked out from the sheet when missing (`isTimesheetFullySigned`). */
  fullyApproved?: boolean | null
}): { collectLines: boolean; rebuildSnapshot: boolean; refreshSignedMoney: boolean } {
  const { sheet, action, selfSigned } = input
  const completes = action === 'counterSign' || (action === 'ownerSign' && selfSigned)
  const rebuildSnapshot = completes && input.bookingsReopened
  // The same reading of the sheet as `timesheetSignedSnapshot`, so lines are never left out of a copy it is about to
  // build. `exportedAtStored` is not asked for: that function builds from the lines whenever `exportedAt` is empty.
  const fullyApproved = input.fullyApproved ?? isTimesheetFullySigned(statusFieldsOf(sheet), timesheetRequiresManagerCounterSign(!selfSigned))
  const copy = sheet.weeklyReportOverride
  const lines = copy && typeof copy === 'object' ? (copy as Sheet).lines : null
  const needsLines = !copy || (!sheet.exportedAt && (rebuildSnapshot || !Array.isArray(lines) || lines.length === 0))
  return { collectLines: fullyApproved && needsLines, rebuildSnapshot, refreshSignedMoney: completes }
}
