/**
 * Manager decisions on a timesheet's price work and expense entries, and which
 * parts of `organizations/{orgId}/settings/timesheet_*` the person whose sheet
 * it is may write.
 *
 * Rule (both apps, enforced by firestore.rules):
 *   - A person never decides their own pay. `payrollLineReviews` and
 *     `extraEntryReviews` are written only by the person's line manager or an
 *     admin. `weeklyReportOverride` (the approved snapshot invoices and weekly
 *     reports read) is written by the owner only when they have no line manager
 *     (a self-signed sheet). Once the line manager has signed, the owner cannot
 *     change `expenseEntries` or `priceWorkEntries`.
 *   - `managerNote` is the owner's "Note to manager". It stays owner-written.
 *   - The authoritative decision for an entry is `extraEntryReviews[entryId]`
 *     `{ decision, revisedAmount, reviewedAmount, reviewedByUserId, reviewedAtMs }`.
 *     A review made against a different amount than the entry now has is stale:
 *     the entry is `pending` again until the manager reviews it. 1.45.0: a review
 *     written from 1.45.0 also stores `reviewedFingerprint`
 *     (`timesheetEntryFingerprint`: the entry's own fields and evidence), and is
 *     stale when the entry's fingerprint differs — any owner change reopens it, as
 *     PAYE does. A review stored before 1.45.0 (no fingerprint) keeps the
 *     amount-only rule, so no older decision is reopened.
 *   - The inline `managerDecision` / `managerRevisedAmount` on each entry is
 *     still written (old builds read it) but the owner can write it too, so it
 *     is trusted only when it lowers the amount paid, or on a legacy sheet
 *     (no `extraEntryReviews` field) that the line manager has already signed,
 *     where the rules stop the owner changing the entries.
 *   - An entry nobody has reviewed counts as `approved` at its own amount, as
 *     both apps create entries today.
 *
 * Plain data only; each app converts its own document shape.
 */

import { TIMESHEET_PAY_CHANGE_MARKER_FIELD } from './timesheetPayChangeMarker'
import { normalizeDocumentId } from './scheduleSources'
import { personIdSet, type PersonRosterRow } from './personIds'
import { parseTimesheetStatusFields } from './timesheetPeriod'
import { documentInstantMs, documentWriteFields, type DocumentWriteFields } from './peopleDocuments'
import { timesheetSheetIsRevision } from './timesheetSnapshot'
import { roundPennies } from './payRate'
import { overtimeFingerprintKey, overtimeFingerprintsMatch } from './bookingFingerprint'
// 1.54.0 (fourth review of #337): the derived id of an entry stored without one (call-time use only; the two modules
// import each other's functions, never values at load).
import { timesheetEntryId } from './workDocumentReaders'

export type TimesheetEntryDecision = 'pending' | 'approved' | 'declined' | 'edited'

export const TIMESHEET_ENTRY_DECISIONS: readonly TimesheetEntryDecision[] = ['pending', 'approved', 'declined', 'edited']

/** Manager-only map: entry id → review. */
export const TIMESHEET_ENTRY_REVIEWS_FIELD = 'extraEntryReviews'

/** Reviewer-only fields (line manager or admin): the review maps and, from 1.74.0, the reviewer's own booking edits. */
export const TIMESHEET_REVIEWER_ONLY_FIELDS = ['payrollLineReviews', 'extraEntryReviews', 'reviewerBookingEdits'] as const

/** The owner writes it only when they have no line manager (self-signed). */
export const TIMESHEET_SELF_SIGNED_OWNER_FIELDS = ['weeklyReportOverride'] as const

/**
 * The manager counter-sign and export fields (`timesheetSignOffWriteFields` role `manager`,
 * `timesheetExportWriteFields`), under their stored names and the `…Ms` names those builders return. Only the
 * line manager or an admin writes them; `timesheetOwnerWriteFields` always drops them.
 */
export const TIMESHEET_MANAGER_SIGN_OFF_FIELDS = [
  'managerSignedAt',
  'managerSignedAtMs',
  'managerSignedByName',
  'managerSignedByUserId',
  'managerSignatureImageBase64',
  'approvedAt',
  'approvedAtMs',
  'approvedByName',
  'exportedAt',
  'exportedAtMs',
] as const

/** Frozen for the owner once the line manager has signed. */
export const TIMESHEET_ENTRY_ARRAY_FIELDS = ['expenseEntries', 'priceWorkEntries'] as const

const AMOUNT_EPSILON = 0.005

export type TimesheetEntryReview = {
  decision: TimesheetEntryDecision
  revisedAmount: number | null
  /** The entry amount the decision was made against. Missing on a review that predates it. */
  reviewedAmount: number | null
  reviewedByUserId: string
  reviewedAtMs: number | null
  /** 1.45.0: `timesheetEntryFingerprint` of the entry the decision was made against; null on older reviews. */
  reviewedFingerprint: string | null
  /**
   * 1.54.0: the review is of a late extra (`lateExtras`, added after the line manager signed). Only such a review, with
   * a fingerprint, ever makes a late extra pay (`timesheetLateExtraDecision`); the person cannot write the map.
   */
  lateExtra: boolean
}

export type TimesheetEntryDecisionSource =
  | 'review'
  | 'stale-review'
  | 'unreviewed'
  | 'legacy-inline'
  | 'inline-lower'

export type TimesheetEntryDecisionResult = {
  decision: TimesheetEntryDecision
  revisedAmount: number | null
  source: TimesheetEntryDecisionSource
}

function finite(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(number) ? number : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Unknown or missing is `approved`, as both apps decode it today. */
export function parseTimesheetEntryDecision(raw: unknown): TimesheetEntryDecision {
  return (TIMESHEET_ENTRY_DECISIONS as readonly unknown[]).includes(raw) ? (raw as TimesheetEntryDecision) : 'approved'
}

/**
 * 1.167.0 (T10, owner 24 Dec): a price work or expense entry a line manager declined and the person changed since. It
 * waits for a review like any changed entry (`pending`) and pays nothing until a reviewer approves it: `pending` with a
 * revised amount of 0, the one stored and read shape on every platform. Any other `pending` entry pays its own amount.
 */
export function timesheetEntryDeclinedWaiting(
  entry: { managerDecision?: unknown; managerRevisedAmount?: unknown } | null | undefined
): boolean {
  return entry?.managerDecision === 'pending' && finite(entry.managerRevisedAmount) === 0
}

/** Shown on such an entry, to the person and to whoever reviews it. */
export const TIMESHEET_ENTRY_DECLINED_WAITING_LABEL = 'Declined, changed since, waiting for review'

/** The revised amount a decision carries: an edit's own, 0 for a declined entry waiting for a review, else none. */
function decidedAmount(decision: TimesheetEntryDecision, revisedAmount: unknown): number | null {
  if (decision === 'edited') return finite(revisedAmount)
  return timesheetEntryDeclinedWaiting({ managerDecision: decision, managerRevisedAmount: revisedAmount }) ? 0 : null
}

function parseReview(raw: unknown): TimesheetEntryReview | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const decision = parseTimesheetEntryDecision(row.decision)
  return {
    decision,
    revisedAmount: decidedAmount(decision, row.revisedAmount),
    reviewedAmount: finite(row.reviewedAmount),
    reviewedByUserId: text(row.reviewedByUserId),
    reviewedAtMs: finite(row.reviewedAtMs),
    reviewedFingerprint: text(row.reviewedFingerprint) || null,
    lateExtra: row.lateExtra === true,
  }
}

function fingerprintText(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

export type TimesheetFingerprintKind = 'priceWork' | 'expense'

/**
 * Rulebook 1.45.0 §8 (review #322): the fingerprint of a timesheet price work or expense entry **as stored** — the
 * row's own name, description, job number, agreed manager (price work), dates, amount (to the penny) and evidence
 * paths (as stored, all of them, sorted, so a reorder never reopens a review). Nothing is defaulted: a missing date or
 * agreed manager fingerprints as missing. `kind` is the array the row is in (`priceWorkEntries` / `expenseEntries`),
 * never guessed from its fields. Decisions and revised amounts are not part of it.
 *
 * One input everywhere: the reader (`parseTimesheetEntries`) computes it from the stored row and returns it as each
 * entry's `reviewFingerprint`; an app keeps that value on its loaded copy, and `timesheetEntryDecision` /
 * `timesheetEntryReviewWriteFields` use a row's `reviewFingerprint` when it carries one, so a display copy (dates
 * filled in, evidence filtered to the owner's files) never decides. A line manager's review stores it
 * (`reviewedFingerprint`); when the stored entry's fingerprint later differs, the review is stale.
 */
export function timesheetEntryFingerprint(entry: Record<string, unknown> | null | undefined, kind: TimesheetFingerprintKind): string {
  const row = entry || {}
  const when = (value: unknown) => {
    const ms = documentInstantMs(value)
    return ms == null ? '' : String(ms)
  }
  const amount = finite(row.amount)
  const evidence = (Array.isArray(row.evidence) ? row.evidence : [])
    .map((item) => (item && typeof item === 'object' ? fingerprintText((item as Record<string, unknown>).path) : ''))
    .filter(Boolean)
    .sort()
  return JSON.stringify([
    kind,
    fingerprintText(row.title),
    fingerprintText(row.details),
    fingerprintText(row.jobNumber),
    kind === 'priceWork' ? fingerprintText(row.agreedManagerName) : '',
    kind === 'expense' ? when(row.date) : '',
    kind === 'priceWork' ? when(row.startDate ?? row.date) : '',
    kind === 'priceWork' ? when(row.endDate) : '',
    amount == null ? '' : (Math.round(amount * 100) / 100).toFixed(2),
    evidence,
  ])
}

/** The array a stored entry id is in (`priceWorkEntries` first), else `fallback`. */
function entryKindInSheet(sheet: Record<string, unknown> | null | undefined, id: string, fallback: TimesheetFingerprintKind): TimesheetFingerprintKind {
  const key = normalizeDocumentId(id)
  if (!key || !sheet) return fallback
  const has = (field: string) =>
    Array.isArray(sheet[field]) &&
    (sheet[field] as unknown[]).some((row) => row && typeof row === 'object' && normalizeDocumentId((row as Record<string, unknown>).id) === key)
  if (has('priceWorkEntries')) return 'priceWork'
  if (has('expenseEntries')) return 'expense'
  return fallback
}

/**
 * The fingerprint a row stands for (review #322 hardening): the value the app computed with the reader for its loaded
 * copy (`trusted`, from `parseTimesheetEntries` → `reviewFingerprint`, passed as an argument), else the row's own
 * fingerprint — it is then the stored row. A `reviewFingerprint` field on the row itself is never read: stored data
 * could carry a forged one.
 */
function rowFingerprint(row: Record<string, unknown>, kind: TimesheetFingerprintKind, trusted?: string | null): string {
  return text(trusted) || timesheetEntryFingerprint(row, kind)
}

/**
 * Rulebook 1.45.0 (review #322): the fingerprints an app computed with `parseTimesheetEntries` for its loaded copy,
 * by entry id, to pass as `entryFingerprints` to `timesheetInvoiceRows` / `timesheetTotals` when the sheet it passes
 * is a display copy (dates filled in, evidence filtered). Never built from stored data.
 */
export function timesheetEntryFingerprintMap(
  entries: ReadonlyArray<{ id?: unknown; reviewFingerprint?: unknown } | null | undefined> | null | undefined
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const entry of entries || []) {
    const id = text(entry?.id)
    const fingerprint = text(entry?.reviewFingerprint)
    if (id && fingerprint) out[normalizeDocumentId(id)] = fingerprint
  }
  return out
}

/** The trusted fingerprint for an entry id from such a map (ids without case). */
export function timesheetTrustedFingerprint(map: Record<string, string> | null | undefined, id: unknown): string | null {
  if (!map) return null
  return map[normalizeDocumentId(id)] ?? null
}

/** The stored map, or null when the sheet has no `extraEntryReviews` field (a legacy sheet). */
export function parseTimesheetEntryReviews(
  sheet: Record<string, unknown> | null | undefined
): Record<string, TimesheetEntryReview> | null {
  const raw = sheet ? sheet[TIMESHEET_ENTRY_REVIEWS_FIELD] : undefined
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const output: Record<string, TimesheetEntryReview> = {}
  for (const [entryId, value] of Object.entries(raw as Record<string, unknown>)) {
    const review = parseReview(value)
    if (review && entryId.trim()) output[entryId] = review
  }
  return output
}

/**
 * The review stored for an entry id. The exact key first; otherwise a key that differs only by letter case
 * (`normalizeDocumentId`), so an upper-case iOS entry id finds a review a web device wrote under lower case.
 */
function reviewFor(
  reviews: Record<string, TimesheetEntryReview>,
  entryId: string
): TimesheetEntryReview | undefined {
  const key = reviewKeyFor(reviews, entryId)
  return key == null ? undefined : reviews[key]
}

/** 1.54.0: the review stored for an entry id (exact key, else one differing only by letter case), or undefined. */
export function timesheetEntryReviewFor(
  reviews: Record<string, TimesheetEntryReview> | null | undefined,
  entryId: unknown
): TimesheetEntryReview | undefined {
  const id = text(entryId)
  return reviews && id ? reviewFor(reviews, id) : undefined
}

/**
 * 1.54.0 (fourth review of #337): whether an entry id can be a key of the review map (`extraEntryReviews.{id}` as a
 * dotted field path): never blank, never with `.`, `/`, `[`, `]`, `*`, `~` or a backtick. A late extra with such an id is
 * ignored (`timesheetLateExtraDecision`), so it never waits for a decision nobody can write.
 */
export function timesheetEntryReviewKeyUsable(id: unknown): boolean {
  const value = text(id)
  // Final check of #337: also never a reserved `__…__` name, and never longer than `TIMESHEET_ENTRY_ID_MAX_LENGTH`
  // (Firestore refuses field paths near 1,500 bytes; a reviewer's save must never throw on one bad row).
  return (
    value !== '' &&
    value.length <= TIMESHEET_ENTRY_ID_MAX_LENGTH &&
    !/^__.*__$/.test(value) &&
    !/[.`~*/[\]]/.test(value)
  )
}

/** Final check of #337: the longest entry id that can be a review key (characters; well under Firestore's byte limit). */
export const TIMESHEET_ENTRY_ID_MAX_LENGTH = 200

/**
 * Final check of #337: the one test of a late extra's own row shared by the reader (`timesheetLateExtraDecision`, so
 * its rows, summary and snapshot) and the writer (`timesheetEntryReviewWriteFields`): a row that can be reviewed has a
 * usable id (`timesheetEntryReviewKeyUsable`) and a title (the entry reader drops an untitled row, so nobody could see
 * it to decide it). Null when it can; else why not.
 */
export function timesheetLateExtraRowProblem(row: Record<string, unknown> | null | undefined): 'id-unusable' | 'no-title' | null {
  if (!timesheetEntryReviewKeyUsable(row?.id)) return 'id-unusable'
  if (!text(row?.title)) return 'no-title'
  return null
}

/**
 * 1.54.0 (fourth review of #337): the signed entries' ids on a stored sheet, without case — each row's stored id, or the
 * derived id (`timesheetEntryId`, with `sheetDocId`) of a row stored without one, as every reader gives it.
 */
export function timesheetSignedEntryKeys(sheet: Record<string, unknown> | null | undefined, sheetDocId?: string | null): Set<string> {
  const keys = new Set<string>()
  if (!sheet || typeof sheet !== 'object') return keys
  for (const [field, kind] of [['priceWorkEntries', 'priceWork'], ['expenseEntries', 'expense']] as const) {
    const rows = Array.isArray(sheet[field]) ? (sheet[field] as unknown[]) : []
    rows.forEach((raw, index) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
      const row = raw as Record<string, unknown>
      const stored = normalizeDocumentId(row.id)
      if (stored) keys.add(stored)
      else if (text(sheetDocId)) keys.add(normalizeDocumentId(timesheetEntryId(text(sheetDocId), kind, index, row)))
    })
  }
  return keys
}

/** The stored key of an entry's review: the exact id, else one that differs only by letter case. */
function reviewKeyFor(reviews: Record<string, TimesheetEntryReview>, entryId: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(reviews, entryId)) return entryId
  const needle = normalizeDocumentId(entryId)
  return Object.keys(reviews).find((candidate) => normalizeDocumentId(candidate) === needle)
}

/** Amount paid for an entry under a decision. */
export function timesheetEntryEffectiveAmount(
  decision: TimesheetEntryDecision,
  revisedAmount: number | null | undefined,
  amount: number
): number {
  if (decision === 'declined' || timesheetEntryDeclinedWaiting({ managerDecision: decision, managerRevisedAmount: revisedAmount })) return 0
  // 1.46.0: a revised amount is money and counts in pennies (`roundPennies`), whatever was stored (older saves kept
  // the unrounded hours-ratio result, e.g. 176.47058823529).
  if (decision === 'edited') {
    const revised = finite(revisedAmount)
    return revised == null ? amount : roundPennies(revised)
  }
  return amount
}

/** Whether the signed copy of the sheet (`weeklyReportOverride`) holds the entry as a row that is not declined. */
function signedCopyPaysEntry(sheet: Record<string, unknown> | null | undefined, id: string): boolean {
  const copy = sheet?.weeklyReportOverride
  if (!copy || typeof copy !== 'object') return false
  const key = normalizeDocumentId(id)
  return ['priceWork', 'expenses'].some((list) => {
    const rows = (copy as Record<string, unknown>)[list]
    return (Array.isArray(rows) ? rows : []).some((row) => row && row.lateExtra !== true && row.decision !== 'declined' && normalizeDocumentId(row.id) === key)
  })
}

/**
 * The decision in effect for one price work or expense entry. `sheet` is the
 * stored timesheet document (its `extraEntryReviews`, `managerSignedAt`, `exportedAt` and signed copy),
 * `entry` the stored entry row (`id`, `amount`, inline `managerDecision`,
 * `managerRevisedAmount`).
 *
 * 1.167.0 (T10): a declined entry the person changed since stays at 0 and waits for a review
 * (`timesheetEntryDeclinedWaiting`): on a sheet with a review map because its declined review is stale, on an older one
 * because the person's save keeps that state in the entry (`timesheetOwnerEntriesNext`, `timesheetSavePlan`). A review
 * made since decides it. A sheet the line manager signed, an exported one, and one whose signed copy already pays the
 * entry keep what they were signed with. So does a revision: the person cannot change its entries, so a decline that no
 * longer matches there was already so on the exported version, which paid the entry. One that version signed at 0 says so in
 * the entry itself (`timesheetSavePlan`), which a revision copies.
 */
export function timesheetEntryDecision(
  sheet: Record<string, unknown> | null | undefined,
  entry: Record<string, unknown> | null | undefined,
  /** 1.45.0: the array the entry is in; found in `sheet` by id when not given. */
  kind?: TimesheetFingerprintKind | null,
  /**
   * 1.45.0: the entry's fingerprint as the reader computed it for the app's loaded copy (`reviewFingerprint` of
   * `parseTimesheetEntries`), when `entry` is that copy rather than the stored row. Never taken from the row.
   */
  trustedFingerprint?: string | null
): TimesheetEntryDecisionResult {
  const row = entry || {}
  const id = text(row.id)
  const amount = finite(row.amount) ?? 0
  const inlineDecision = parseTimesheetEntryDecision(row.managerDecision)
  const inline: TimesheetEntryDecisionResult = {
    decision: inlineDecision,
    revisedAmount: decidedAmount(inlineDecision, row.managerRevisedAmount),
    source: 'legacy-inline',
  }
  const inlineWaits = timesheetEntryDeclinedWaiting(row)
  const reviews = parseTimesheetEntryReviews(sheet)
  const status = parseTimesheetStatusFields(sheet || {})
  // Any change since the review reopens it; a declined one stays at 0 until then.
  const staleReview = (review: TimesheetEntryReview): TimesheetEntryDecisionResult => {
    const declined = review.decision === 'declined' || (review.decision === 'pending' && review.revisedAmount === 0)
    const settled = status.managerSignedAtMs != null || status.exportedAtMs != null || timesheetSheetIsRevision(sheet) || signedCopyPaysEntry(sheet, id)
    return { decision: 'pending', revisedAmount: declined && !settled ? 0 : null, source: 'stale-review' }
  }

  let base: TimesheetEntryDecisionResult
  if (reviews == null) {
    // Legacy sheet. Inline values are trusted once the line manager has signed: the rules then
    // stop the owner changing the entries, and the manager signed with these decisions on screen.
    if (status.managerSignedAtMs != null) return inline
    base = { decision: 'approved', revisedAmount: null, source: 'unreviewed' }
  } else {
    const review = id ? reviewFor(reviews, id) : undefined
    if (!review) {
      base = { decision: 'approved', revisedAmount: null, source: 'unreviewed' }
    } else if (review.lateExtra) {
      // 1.54.0 (third review of #337): a review written for a late extra is never a signed entry's review, even under
      // the same id in another letter case (`timesheetEntryReviewWriteFields` refuses to write one there).
      base = { decision: 'pending', revisedAmount: null, source: 'stale-review' }
    } else if (
      review.reviewedFingerprint != null &&
      review.reviewedFingerprint !== rowFingerprint(row, kind ?? entryKindInSheet(sheet, id, row.startDate != null ? 'priceWork' : 'expense'), trustedFingerprint)
    ) {
      // 1.45.0: any change to the entry's own fields or evidence since the review reopens it.
      base = staleReview(review)
    } else if (review.reviewedAmount != null && Math.abs(review.reviewedAmount - amount) >= AMOUNT_EPSILON) {
      base = staleReview(review)
    } else {
      base = { decision: review.decision, revisedAmount: review.revisedAmount, source: 'review' }
      // An approval or an edit made since the person's change decides, whatever is still inside the entry. A declined
      // review older than fingerprints cannot tell that the words changed; the entry's own state can.
      if (inlineWaits && review.decision !== 'pending') {
        return review.decision === 'declined' && review.reviewedFingerprint == null ? { ...inline, source: 'stale-review' } : base
      }
    }
  }

  // The owner can write the inline value, so it only ever lowers what is paid.
  const inlinePaid = timesheetEntryEffectiveAmount(inline.decision, inline.revisedAmount, amount)
  const basePaid = timesheetEntryEffectiveAmount(base.decision, base.revisedAmount, amount)
  if (inlinePaid < basePaid - AMOUNT_EPSILON || (inlineWaits && base.source === 'unreviewed')) return { ...inline, source: 'inline-lower' }
  return base
}

export type TimesheetEntryReviewInput = {
  id: string
  amount: number
  managerDecision: TimesheetEntryDecision
  managerRevisedAmount?: number | null
  /**
   * 1.45.0: the stored row's fingerprint as the reader returned it (`reviewFingerprint`). With it the review stores
   * `reviewedFingerprint`; without it (an older caller passing only id and amount) the review is written amount-only.
   */
  reviewFingerprint?: string | null
  /** 1.54.0: a late extra (`lateExtras`); its review is written with `lateExtra: true` and only with a fingerprint. */
  lateExtra?: boolean
  title?: unknown
  [field: string]: unknown
}

function sameNumber(a: number | null | undefined, b: number | null | undefined): boolean {
  const left = finite(a)
  const right = finite(b)
  if (left == null || right == null) return left == null && right == null
  return Math.abs(left - right) < AMOUNT_EPSILON
}

/**
 * Dotted update fields (`extraEntryReviews.{entryId}`) for every entry whose
 * decision, revised amount, or reviewed amount differs from the stored review.
 * Line manager and admin writes only. Pass `stored` as parsed from the sheet
 * (null for a legacy sheet: every entry is written, which moves it to the map).
 * Empty when nothing changed. Use with `updateDoc` (web) / `updateData` (iOS).
 */
export function timesheetEntryReviewWriteFields(input: {
  stored: Record<string, TimesheetEntryReview> | null | undefined
  entries: readonly TimesheetEntryReviewInput[]
  reviewedByUserId: string
  reviewedAtMs: number
  /**
   * 1.54.0 (third review of #337): the stored document's `exportedAt` is set (`timesheetExportedFieldSet`). An exported
   * sheet's late extras are frozen: no late extra's decision is written.
   */
  exported?: boolean | null
  /**
   * 1.54.0 (third review of #337): the ids of the signed entries (`priceWorkEntries` / `expenseEntries`) when `entries`
   * does not list them all. The signed entries in `entries` always count.
   */
  signedEntryIds?: ReadonlyArray<unknown> | null
  /**
   * 1.54.0 (fourth review of #337): the stored sheet (its `priceWorkEntries` / `expenseEntries`) and its document id. The
   * writer derives the signed entries' ids from it itself — stored ids, and the derived id (`timesheetEntryId`) of an
   * entry stored without one — so a late review is never written under a signed entry's key whatever `entries` lists.
   */
  sheet?: Record<string, unknown> | null
  sheetDocId?: string | null
}): Record<string, Record<string, unknown>> {
  // Verification of #337: without `sheet.lateExtras`, each late entry in `entries` must carry its stored `title` (a
  // late entry without a usable title and id is never written, as the reader ignores it).
  const stored = input.stored || {}
  const reviewer = text(input.reviewedByUserId)
  const output: Record<string, Record<string, unknown>> = {}
  // 1.54.0 (third review of #337): a late extra and a signed entry never share a review. A late extra whose id is a
  // signed entry's (ids without case), or an earlier late extra's, is never written (it is ignored for pay,
  // `timesheetLateExtraDecision`); and a stored review is never overwritten by the other kind (a late extra's review
  // never replaces a signed entry's, and the reverse).
  const signedIds = new Set<string>()
  for (const raw of input.signedEntryIds ?? []) {
    const key = normalizeDocumentId(raw)
    if (key) signedIds.add(key)
  }
  for (const key of timesheetSignedEntryKeys(input.sheet, input.sheetDocId)) signedIds.add(key)
  for (const entry of input.entries) {
    if (entry.lateExtra === true) continue
    const key = normalizeDocumentId(entry.id)
    if (key) signedIds.add(key)
  }
  // Verification of #337: the stored late extras (`sheet.lateExtras`), first row of each id (as the reader keeps it).
  // A late entry is judged on that stored row — its title and id — so a caller need not pass the title, and a duplicate
  // whose first row cannot be reviewed is never written either (`timesheetLateExtraRowProblem`, the reader's test).
  const storedLate = new Map<string, Record<string, unknown>>()
  const lateRows = input.sheet && Array.isArray(input.sheet.lateExtras) ? (input.sheet.lateExtras as unknown[]) : []
  for (const raw of lateRows) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const key = normalizeDocumentId((raw as Record<string, unknown>).id)
    if (key && !storedLate.has(key)) storedLate.set(key, raw as Record<string, unknown>)
  }
  const lateSeen = new Set<string>()
  for (const entry of input.entries) {
    const id = text(entry.id)
    if (!id || !timesheetEntryReviewKeyUsable(id)) continue
    if (entry.lateExtra === true) {
      const key = normalizeDocumentId(id)
      // The first row of an id decides for every row of it (seen before the problem check).
      const firstSeen = lateSeen.has(key)
      lateSeen.add(key)
      if (input.exported === true || signedIds.has(key) || firstSeen) continue
      if (timesheetLateExtraRowProblem(storedLate.get(key) ?? entry)) continue
    }
    const decision = parseTimesheetEntryDecision(entry.managerDecision)
    const revisedAmount = decidedAmount(decision, entry.managerRevisedAmount)
    const amount = finite(entry.amount) ?? 0
    const fingerprint = text(entry.reviewFingerprint) || null
    const late = entry.lateExtra === true
    // 1.54.0: a late extra's decision counts only against the fingerprint it was made on.
    if (late && fingerprint == null) continue
    let storedKey = input.stored ? reviewKeyFor(stored, id) : undefined
    let prior = storedKey != null ? stored[storedKey] : undefined
    if (prior && (prior.lateExtra === true) !== late) {
      // A late review never replaces a signed entry's. A signed entry whose id matches a stored late review only
      // without case writes its own review under its exact id (fourth review of #337: a later decision of the signed
      // entry still applies); one stored under its exact id was never a valid late review (that late extra is ignored)
      // and is replaced.
      if (late) continue
      if (storedKey !== id) storedKey = undefined
      prior = undefined
    }
    // Whether the stored review still applies to the entry as stored (the reader's rule, `timesheetEntryDecision`).
    const priorCurrent =
      prior != null &&
      (prior.reviewedFingerprint != null && fingerprint != null
        ? prior.reviewedFingerprint === fingerprint
        : prior.reviewedAmount == null || sameNumber(prior.reviewedAmount, amount))
    // 1.45.0 (review #322, §1 partial writes): only the reviews this save changes are written — a current review whose
    // decision and revised amount are unchanged is never rewritten (its reviewer, time and stored fields stay, an
    // older review is not stamped with a fingerprint); an entry still pending with no current review has nothing to
    // record.
    if (input.stored && prior && priorCurrent && (prior.lateExtra === true) === late && prior.decision === decision && sameNumber(prior.revisedAmount, revisedAmount)) continue
    // A declined entry waiting since the person's change is no decision either: its declined review stays (1.167.0).
    if (input.stored && decision === 'pending' && (!priorCurrent || revisedAmount === 0)) continue
    // A review stored under the id in another letter case is updated under that key, never a second one.
    output[`${TIMESHEET_ENTRY_REVIEWS_FIELD}.${storedKey ?? id}`] = {
      decision,
      revisedAmount,
      reviewedAmount: amount,
      ...(fingerprint != null ? { reviewedFingerprint: fingerprint } : {}),
      ...(late ? { lateExtra: true } : {}),
      reviewedByUserId: reviewer,
      reviewedAtMs: Math.round(Number(input.reviewedAtMs) || 0),
    }
  }
  return output
}

/** Stored review map after applying `timesheetEntryReviewWriteFields` output. */
export function timesheetEntryReviewsAfterWrite(
  stored: Record<string, TimesheetEntryReview> | null | undefined,
  written: Record<string, Record<string, unknown>>
): Record<string, TimesheetEntryReview> | null {
  const keys = Object.keys(written)
  if (keys.length === 0) return stored ?? null
  const output: Record<string, TimesheetEntryReview> = { ...(stored || {}) }
  const prefix = `${TIMESHEET_ENTRY_REVIEWS_FIELD}.`
  for (const key of keys) {
    const review = parseReview(written[key])
    if (review && key.startsWith(prefix)) output[key.slice(prefix.length)] = review
  }
  return output
}

/**
 * Whether a timesheet write counts as the reviewer's (line manager or admin) — the
 * same test as firestore.rules `isTimesheetReviewer`. Never the subject: a write by the
 * person whose sheet it is, under any of their ids (their own id, `writerFormerIds`,
 * `writerAliasIds`, and with `roster` every id `personIdSet` finds), is the owner's — admins
 * and the Super Admin included (rulebook 1.30.2; before it an admin counted as the reviewer of
 * their own sheet and could counter-sign it). Otherwise admins always; else someone whose own
 * id or former invite id is one of the subject's line managers (`lineManagerIds`).
 * A self-signed owner (`timesheetSelfSigned`) signs through the owner path
 * (`timesheetOwnerWriteFields` with `subjectHasLineManager: false`).
 */
export function timesheetWriterIsReviewer(input: {
  writerUserId: string | null | undefined
  subjectUserId: string | null | undefined
  writerIsAdmin?: boolean | null
  writerFormerIds?: readonly string[] | null
  /** Other users documents on the writer's email (`sameEmailUserIds`). */
  writerAliasIds?: readonly string[] | null
  subjectLineManagerIds?: readonly string[] | null
  /** The organisation roster: the writer's ids are `personIdSet(writer, roster)`. */
  roster?: ReadonlyArray<PersonRosterRow> | null
}): boolean {
  const writer = text(input.writerUserId).toLowerCase()
  if (!writer) return false
  const writerIds = personIdSet(
    {
      id: text(input.writerUserId),
      formerUserIds: input.writerFormerIds ?? [],
      sameEmailUserIds: input.writerAliasIds ?? [],
    },
    input.roster ?? []
  )
  const keys = new Set([writer, ...writerIds.map((id) => text(id).toLowerCase())].filter(Boolean))
  if (keys.has(text(input.subjectUserId).toLowerCase())) return false
  if (input.writerIsAdmin === true) return true
  // Line managers: the writer's own id or a former invite id (as the rules read `formerUserIds`).
  const managerKeys = new Set(
    [writer, ...(input.writerFormerIds ?? []).map((id) => text(id).toLowerCase())].filter(Boolean)
  )
  return (input.subjectLineManagerIds ?? []).some((id) => managerKeys.has(text(id).toLowerCase()))
}

/**
 * The owner's save without the parts only a reviewer writes. Always drops `payrollLineReviews`,
 * `extraEntryReviews` (and its dotted keys) and the manager sign-off and export fields
 * (`TIMESHEET_MANAGER_SIGN_OFF_FIELDS`, including dotted keys under them); drops `weeklyReportOverride` when the
 * owner has a line manager; drops the entry arrays once the sheet carries a manager sign-off
 * (`managerSignedAt` / `approvedAt`). The owner's own fields (`managerNote`, their operative signature) stay.
 * The result is what the owner may send: each app writes only the fields that changed, as a partial update
 * (`updateDoc` / `updateData`), so stored manager values are never resent. A reviewer saving someone else's
 * sheet does not use this.
 *
 * `clearsManagerSignOff` (owner decision 23 Dec): a self-signed person changed price work or an expense on a sheet an
 * earlier line manager had signed. The entries go even though the sheet is signed, and the sign-off fields that are
 * blank in `fields` stay in so the write clears them; a value is never written, `exportedAt` never in either case, and
 * with a line manager the option does nothing.
 */
export function timesheetOwnerWriteFields<T extends Record<string, unknown>>(
  fields: T,
  input: { subjectHasLineManager: boolean; managerSigned: boolean; clearsManagerSignOff?: boolean }
): Partial<T> {
  const output: Record<string, unknown> = { ...fields }
  const clearing = input.clearsManagerSignOff === true && !input.subjectHasLineManager
  const drop = (key: string) => {
    for (const written of Object.keys(output)) {
      if (written === key || written.startsWith(`${key}.`)) delete output[written]
    }
  }
  for (const key of TIMESHEET_REVIEWER_ONLY_FIELDS) drop(key)
  // 1.99.0: the server's pay-change marker is never an app write.
  drop(TIMESHEET_PAY_CHANGE_MARKER_FIELD)
  for (const key of TIMESHEET_MANAGER_SIGN_OFF_FIELDS) {
    const blank = output[key] === null || output[key] === ''
    if (!(clearing && blank && !key.startsWith('exportedAt'))) drop(key)
  }
  if (input.subjectHasLineManager) {
    for (const key of TIMESHEET_SELF_SIGNED_OWNER_FIELDS) drop(key)
  }
  if (input.managerSigned && !clearing) {
    for (const key of TIMESHEET_ENTRY_ARRAY_FIELDS) drop(key)
  }
  // 1.45.0 (review #322): a fingerprint is never stored on an entry (the reader computes it; a stored one is ignored).
  for (const key of TIMESHEET_ENTRY_ARRAY_FIELDS) {
    if (Array.isArray(output[key])) {
      output[key] = (output[key] as unknown[]).map((row) => {
        if (!row || typeof row !== 'object' || !('reviewFingerprint' in (row as object))) return row
        const { reviewFingerprint: _ignored, ...rest } = row as Record<string, unknown>
        void _ignored
        return rest
      })
    }
  }
  return output as Partial<T>
}

/** Fields never part of a timesheet diff: write metadata the app stamps itself, and create-only identity. */
// 1.99.0: and the server's pay-change marker (`TIMESHEET_PAY_CHANGE_MARKER_FIELD`): no app ever writes or removes it.
const TIMESHEET_DIFF_IGNORED_FIELDS = ['updatedAt', 'updatedBy', 'updatedFrom', 'createdAt', TIMESHEET_PAY_CHANGE_MARKER_FIELD] as const

/**
 * 1.9.0 (§1, §8): what a timesheet save writes — the fields that differ between `base`, the sheet as this editor
 * loaded it, and `next`, the sheet it would save (both in stored field shape). `{ set, remove }`; a `null` in `next`
 * removes a field only when `base` had one. A field the editor did not change is never sent, so an owner's
 * signature, expenses or price work saved on another device after this editor loaded the sheet stay as stored
 * (before 1.9.0 the save diffed the whole local draft against the server copy and wrote every difference back).
 * Without a `base` (a sheet that was never loaded) every non-null field of `next` is written.
 */
export function timesheetChangedFields(
  base: Record<string, unknown> | null | undefined,
  next: Record<string, unknown>
): DocumentWriteFields {
  const strip = (row: Record<string, unknown> | null | undefined) => {
    if (!row) return row
    const out: Record<string, unknown> = { ...row }
    for (const key of TIMESHEET_DIFF_IGNORED_FIELDS) delete out[key]
    return out
  }
  return documentWriteFields(strip(base) ?? null, strip(next) ?? {}, { createOnly: ['userId'] })
}

// MARK: - Payroll line reviews (1.10.0, L13)

export type PayrollLineReview = {
  decision: TimesheetEntryDecision
  /** The amount an `edited` decision pays; null otherwise. */
  revisedAmount: number | null
  /**
   * 1.46.0 Edit hours (`revisedPayrollLineAmounts` → `PayrollLineEditReviewFields`), on an `edited` review only; null
   * when the review was stored without them (older reviews, approve / decline). The hours and money of each part.
   */
  revisedStandardHours?: number | null
  revisedOvertimeHours?: number | null
  revisedOvertimeClockHours?: number | null
  revisedOvertimeMultiplier?: number | null
  revisedStandardAmount?: number | null
  revisedOvertimeAmount?: number | null
  /** The booking fingerprint the review was made against (`overtimeBookingFingerprint`); null when not stored. */
  reviewedBookingFingerprint?: string | null
}

/**
 * Rulebook 1.46.0: the identity of a review as it applies to a line — its decision, amount, the Edit hours fields and
 * the booking fingerprint — so a signed snapshot line can record which review was applied when it was signed
 * (`appliedReviewKey`) and a later save re-applies a review only when it is a different one. '' for no review.
 */
export function payrollLineReviewKey(review: PayrollLineReview | null | undefined): string {
  if (!review) return ''
  const n = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : '')
  return [
    review.decision,
    n(review.revisedAmount),
    n(review.revisedStandardHours),
    n(review.revisedOvertimeHours),
    n(review.revisedOvertimeClockHours),
    n(review.revisedOvertimeMultiplier),
    n(review.revisedStandardAmount),
    n(review.revisedOvertimeAmount),
    overtimeFingerprintKey(review.reviewedBookingFingerprint ?? ''),
  ].join('|')
}

/**
 * A live payroll line as the review is checked against it: the booking's fingerprint as it is now, whether the line is
 * an overtime line, and whether the booking now has its own overtime line on the sheet. A signed snapshot line is
 * checked the same way with the values it was signed with (`bookingFingerprint`, `bookingHadOvertimeLine`).
 */
export type PayrollLineLiveBooking = {
  bookingFingerprint?: string | null
  isOvertimeLine?: boolean | null
  bookingHasOvertimeLine?: boolean | null
}

/**
 * The line manager's review of one payroll (labour) line, `sheet.payrollLineReviews[lineId]`. The line id is matched
 * as stored first, then without case (`normalizeDocumentId`): iOS keys reviews by `UUID.uuidString` (upper case) and
 * web by the stored line id, so either app finds the other's review. Null when the line has no review.
 */
export function payrollLineReview(
  sheet: Record<string, unknown> | null | undefined,
  lineId: string | null | undefined,
  live?: PayrollLineLiveBooking | null
): PayrollLineReview | null {
  const raw = sheet && typeof sheet === 'object' ? (sheet as Record<string, unknown>).payrollLineReviews : null
  if (!raw || typeof raw !== 'object') return null
  const reviews = raw as Record<string, unknown>
  const id = typeof lineId === 'string' ? lineId.trim() : ''
  if (!id) return null
  let value = Object.prototype.hasOwnProperty.call(reviews, id) ? reviews[id] : undefined
  if (value === undefined) {
    const needle = normalizeDocumentId(id)
    const key = Object.keys(reviews).find((candidate) => normalizeDocumentId(candidate) === needle)
    value = key == null ? undefined : reviews[key]
  }
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const decision = parseTimesheetEntryDecision(row.decision)
  const revised = typeof row.revisedAmount === 'number' && Number.isFinite(row.revisedAmount) ? row.revisedAmount : null
  // 1.46.0: a review made against a booking that has changed since is stale — the line is pending at its live amount
  // (as a stale price work / expense review). Only when both the review and the live line carry a fingerprint; older
  // reviews and callers without one keep the review.
  const storedFingerprint = typeof row.reviewedBookingFingerprint === 'string' ? row.reviewedBookingFingerprint.trim() : ''
  const liveFingerprint = typeof live?.bookingFingerprint === 'string' ? live.bookingFingerprint.trim() : null
  // Slot spellings compared canonically (`overtimeFingerprintsMatch`): a review written on one app matches the booking
  // read on the other (`CUSTOM` on web, `CUSTOM_HOURS` on iOS).
  if (storedFingerprint && liveFingerprint != null && !overtimeFingerprintsMatch(storedFingerprint, liveFingerprint)) return null
  const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  // 1.46.0 (review): a standard-line review that carries overtime money was made when the booking had no overtime
  // line. The fingerprint does not cover the working hours, so if a working-hours change has since given the booking
  // its own overtime line, the review is stale too — the overtime is never paid on both lines.
  if (
    decision === 'edited' &&
    live?.isOvertimeLine !== true &&
    live?.bookingHasOvertimeLine === true &&
    ((num(row.revisedOvertimeAmount) ?? 0) > 0 || (num(row.revisedOvertimeHours) ?? 0) > 0)
  ) {
    return null
  }
  if (decision !== 'edited') return { decision, revisedAmount: null }
  const review: PayrollLineReview = { decision, revisedAmount: revised }
  const standardHours = num(row.revisedStandardHours)
  const overtimeHours = num(row.revisedOvertimeHours)
  if (standardHours != null && overtimeHours != null) {
    review.revisedStandardHours = standardHours
    review.revisedOvertimeHours = overtimeHours
    review.revisedOvertimeClockHours = num(row.revisedOvertimeClockHours) ?? overtimeHours
    review.revisedOvertimeMultiplier = num(row.revisedOvertimeMultiplier)
    review.revisedStandardAmount = num(row.revisedStandardAmount) ?? 0
    review.revisedOvertimeAmount = num(row.revisedOvertimeAmount) ?? 0
  }
  if (storedFingerprint) review.reviewedBookingFingerprint = storedFingerprint
  return review
}
