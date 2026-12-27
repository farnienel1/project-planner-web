/**
 * Rulebook 1.142.0 §8 (Android P235): exporting signed timesheets: what one sheet's stamp may do, the pay runs an export
 * is sent in, the email each run sends, who it may go to, and every word shown around it. Moved unchanged from web
 * (`stampTimesheetExport`, `TimesheetsScreen`, `exportSkipReasons.ts`, `exportEmailRecipients.ts`, `exportPayGate.ts`,
 * `timesheetExportRun.ts`, `timesheetExport.ts`). Which sheets may be exported stays `signedTimesheetActions`; the
 * transaction, the PDF drawing, the backup upload and the send stay in each app.
 */
import {
  SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE,
  timesheetChangeIsPayOnly,
  timesheetSheetChangedByReviewer,
  type SignedTimesheetSheet,
} from './timesheetBookingChanges'
import { calendarDayOfDayKey } from './englishText'
import { timesheetExportEmailBatches, type TimesheetExportEmailBatch, type TimesheetExportEmailSheet, type TimesheetExportPayStatus } from './timesheetExportDelivery'
import {
  TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE,
  timesheetLateExtrasSummary,
  type TimesheetChanges,
} from './timesheetLateExtras'
import { fileNameSafeText, fileNameWithin, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetExportedFieldSet } from './timesheetSnapshot'

export type TimesheetExportStampDecision = 'missing' | 'already-exported' | 'superseded' | 'late-extras-waiting' | 'stamped'

/**
 * What Export's stamp does to one stored sheet, read fresh inside the transaction that writes it. `weeklyReportOverride` is
 * the signed copy about to be written with `exportedAt` (`timesheetSignedCopyStoredFields`):
 * - `missing`: no stored sheet, or no signed copy to write;
 * - `already-exported`: the stored `exportedAt` is set (`timesheetExportedFieldSet`), left exactly as it is;
 * - `superseded`: the pay run's next version exists (`nextVersionExists`; pass false when the app does not look);
 * - `late-extras-waiting`: its late extras now wait for the line manager with that signed copy;
 * - `stamped`: write the signed copy and `exportedAt` (`timesheetExportWriteFields`), and nothing else.
 * Every stored copy of a sheet is asked; the first answer that is not `stamped` stops the write.
 */
export function timesheetExportStampDecision(input: {
  stored: Record<string, unknown> | null | undefined
  nextVersionExists?: boolean | null
  weeklyReportOverride: unknown
  /** The stored document's id (an entry stored without an id takes its derived one). */
  sheetDocId?: string | null
  /** Only when `stored` is an app's loaded copy: its entries' fingerprints (`timesheetEntryFingerprintMap`). */
  entryFingerprints?: Record<string, string> | null
}): TimesheetExportStampDecision {
  const stored = input?.stored
  if (!stored || typeof stored !== 'object' || !input.weeklyReportOverride) return 'missing'
  if (timesheetExportedFieldSet(stored.exportedAt)) return 'already-exported'
  if (input.nextVersionExists === true) return 'superseded'
  const late = timesheetLateExtrasSummary(
    { ...stored, weeklyReportOverride: input.weeklyReportOverride },
    { entryFingerprints: input.entryFingerprints ?? null, exportedAtStored: false, ...(input.sheetDocId ? { sheetDocId: input.sheetDocId } : {}) }
  )
  return late.waitingForLineManager ? 'late-extras-waiting' : 'stamped'
}

/** A pay run's dates in file names and the email subject: "16.09.26 30.09.26", from organisation-zone day keys. '' when a key is not one. */
export function timesheetPaymentRunStamp(startDayKey: string, endDayKey: string): string {
  const text = (dayKey: string) => {
    const day = calendarDayOfDayKey(dayKey)
    if (!day) return ''
    return `${String(day.d).padStart(2, '0')}.${String(day.m).padStart(2, '0')}.${String(day.y).slice(-2)}`
  }
  const [start, end] = [text(startDayKey), text(endDayKey)]
  return start && end ? `${start} ${end}` : ''
}

/** The longest attachment name the email function takes (`functions/email/attachments.js`), in characters. */
export const TIMESHEET_EXPORT_FILE_NAME_MAX = 200

/**
 * "Ada Booked timesheet for payment run date 16.09.26 30.09.26.pdf": the exported PDF, its backup and the attachment.
 * Rulebook 1.166.0 §16: always a name the email function takes, because one refused name stops the whole pay run's email
 * after its sheets are stamped. The name's file characters are cleaned (`fileNameSafeText`), a control character (a
 * pasted tab or line break) becomes a space, and a name too long for `TIMESHEET_EXPORT_FILE_NAME_MAX` is cut at its end,
 * never the pay run's dates. Any other name is the file name it always was.
 */
export function timesheetExportFileName(personName: string, paymentRunStamp: string): string {
  const rest = ` timesheet for payment run date ${paymentRunStamp}.pdf`
  let name = fileNameSafeText(personName).replace(/[\u0000-\u001f\u007f]/g, ' ')
  const room = Math.max(0, TIMESHEET_EXPORT_FILE_NAME_MAX - rest.length)
  // A cut never leaves half of a two-part character (an emoji) behind.
  if (name.length > room) name = name.slice(0, room).replace(/[\ud800-\udbff]$/, '').trimEnd()
  return `${name}${rest}`
}

/** "Timesheet-Ada_Booked-1791187620.pdf": the PDF a person generates themself. */
export function timesheetGeneratedFileName(personName: string, generatedAtMs: number, extension = 'pdf'): string {
  const cleaned = fileNameSafeText(personName).replace(/\s+/g, '_').trim() || 'Timesheet'
  const rest = `-${Math.floor(generatedAtMs / 1000)}.${extension}`
  // A long name is cut, never the time and the ending.
  return `${fileNameWithin(`Timesheet-${cleaned}`, TIMESHEET_EXPORT_FILE_NAME_MAX - rest.length)}${rest}`
}

/** One pay run of an export: `indexes` are the positions of its sheets in the list given. */
export type TimesheetExportRunGroup = TimesheetExportEmailBatch & { paymentRunStamp: string }

/** The pay runs of an export in the order they are sent, oldest first: `timesheetExportEmailBatches` with the run's stamp. */
export function timesheetExportRunGroups(sheets: ReadonlyArray<TimesheetExportEmailSheet>): TimesheetExportRunGroup[] {
  return timesheetExportEmailBatches(sheets).map((batch) => ({ ...batch, paymentRunStamp: timesheetPaymentRunStamp(batch.startDayKey, batch.endDayKey) }))
}

/** One email's limits: files, and their size in all before base64 (the email function's). */
export const TIMESHEET_EXPORT_MAX_ATTACHMENTS = 80
export const TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
/** Web's own send route: the longest base64 text of one file it attaches. */
export const TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS = 2_000_000
/** Why a run's email was not sent when its files are over the limit and not all of them have a backup link. */
export const TIMESHEET_EXPORT_TOO_LARGE_REASON = 'the PDFs are too large to attach'

/** One sheet's built PDF: `downloadUrl` when its backup uploaded, `byteLength` its size when known. */
export type TimesheetExportFile = { fileName: string; downloadUrl?: string | null; byteLength?: number | null }

export type TimesheetExportEmailData = {
  /** "1 – 15 December 2026". */
  weekTitle: string
  paymentRunStamp: string
  /** How many PDFs were built, never how many sheets the run has. */
  timesheetCount: number
  attachmentNames: string[]
  /** The backups that uploaded, in file order. */
  downloadLinks: Array<{ fileName: string; url: string }>
  /** Positions in `files` of the PDFs this email is about. */
  fileIndexes: number[]
  /**
   * `attach` while the files are within the limits; over them `linksOnly` when every file has a link, else `tooLarge`
   * (nothing is sent: `TIMESHEET_EXPORT_TOO_LARGE_REASON`). A file of unknown size counts as 0.
   */
  delivery: 'attach' | 'linksOnly' | 'tooLarge'
}

/**
 * The email one pay run sends. `files` are the run's sheets in the group's order (`indexes`), null for a PDF that could
 * not be built. Null when none was built: that run sends no email. It goes only to `timesheetExportRecipientCheck`.
 *
 * `limits`: what the app's own way to the email service carries, when that is less than one email's limits
 * (`TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES`): the files' size in all, and one file's. Never raises them.
 */
export function timesheetExportEmailData(input: {
  run: Pick<TimesheetExportRunGroup, 'periodText' | 'paymentRunStamp'>
  files: ReadonlyArray<TimesheetExportFile | null | undefined>
  limits?: { totalBytes?: number | null; fileBytes?: number | null } | null
}): TimesheetExportEmailData | null {
  const built = (input?.files ?? []).flatMap((file, index) => (file ? [{ file, index }] : []))
  if (built.length === 0) return null
  const downloadLinks = built.flatMap(({ file }) => (file.downloadUrl ? [{ fileName: file.fileName, url: file.downloadUrl }] : []))
  const sizes = built.map(({ file }) => (Number(file.byteLength) > 0 ? Number(file.byteLength) : 0))
  const bytes = sizes.reduce((sum, size) => sum + size, 0)
  const most = Math.min(TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES, input.limits?.totalBytes ?? Infinity)
  const mostEach = input.limits?.fileBytes ?? Infinity
  const fits = built.length <= TIMESHEET_EXPORT_MAX_ATTACHMENTS && bytes <= most && sizes.every((size) => size <= mostEach)
  return {
    weekTitle: input.run.periodText,
    paymentRunStamp: input.run.paymentRunStamp,
    timesheetCount: built.length,
    attachmentNames: built.map(({ file }) => file.fileName),
    downloadLinks,
    fileIndexes: built.map(({ index }) => index),
    delivery: fits ? 'attach' : downloadLinks.length === built.length ? 'linksOnly' : 'tooLarge',
  }
}

// MARK: - Asking the email service again (P651)
// The sheets are already stamped exported by then, so one busy moment must not lose the email.

/** The longest a refused email waits before it is asked again; a longer Retry-After is reported as not sent. */
export const TIMESHEET_EXPORT_EMAIL_RETRY_MAX_WAIT_MS = 120_000
/** Used when a 429 carries no Retry-After that can be read. */
export const TIMESHEET_EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS = 5_000

/** Milliseconds to wait from a Retry-After header (seconds, or an HTTP date); null when it cannot be read. */
export function retryAfterMs(header: string | null | undefined, nowMs: number): number | null {
  const text = (header ?? '').trim()
  if (!text) return null
  if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Math.round(Number(text) * 1000))
  const at = Date.parse(text)
  if (Number.isNaN(at)) return null
  return Math.max(0, at - nowMs)
}

/**
 * Whether an export email that was not sent is asked for once more, and after how many milliseconds. Only once
 * (`sends`: how often it has been sent, this answer included), always with the same request id, so an email that did go
 * out is never delivered twice:
 * - 429, too many requests: after its Retry-After (`TIMESHEET_EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS` without one); not at all
 *   when that is longer than `TIMESHEET_EXPORT_EMAIL_RETRY_MAX_WAIT_MS`;
 * - 500 and over, or no answer (`status` null): at once;
 * - any other answer is a refusal: stop.
 */
export function timesheetExportEmailRetry(input: {
  status: number | null | undefined
  /** The answer's Retry-After header, as it came. */
  retryAfter?: string | null
  sends: number
  nowMs: number
}): { askAgain: boolean; waitMs: number } {
  const stop = { askAgain: false, waitMs: 0 }
  if (!(input.sends < 2)) return stop
  if (input.status === 429) {
    const waitMs = retryAfterMs(input.retryAfter, input.nowMs) ?? TIMESHEET_EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS
    return waitMs > TIMESHEET_EXPORT_EMAIL_RETRY_MAX_WAIT_MS ? stop : { askAgain: true, waitMs }
  }
  return input.status == null || input.status >= 500 ? { askAgain: true, waitMs: 0 } : stop
}

// MARK: - Who the email may go to (1.54.1 §8, §16)
// It carries every exported person's rates and pay, so it goes to the person running the export only: their signed-in
// email. No typed address, no accounts address and no exported person.

/** Typed addresses beyond the caller's own (none for this email). */
export const TIMESHEET_EXPORT_TYPED_RECIPIENTS_MAX = 0

export const TIMESHEET_EXPORT_RECIPIENT_REFUSED_MESSAGE =
  'Timesheet exports are emailed to your own sign-in email address only.'

export const TIMESHEET_EXPORT_NO_SIGN_IN_EMAIL_MESSAGE =
  'Your account has no sign-in email address, so the export could not be emailed.'

function normalizedEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export type TimesheetExportRecipientCheck =
  | { allowed: true; recipient: string }
  | { allowed: false; reason: 'no_caller_email' | 'not_caller'; message: string }

/**
 * `requested` is the address the screen sent; `callerEmail` the email on the signed-in user's ID token (not checked as verified). Allowed
 * only when they are the same address (case and spaces ignored); the recipient is then the caller's own address.
 */
export function timesheetExportRecipientCheck(input: {
  requested: unknown
  callerEmail: unknown
}): TimesheetExportRecipientCheck {
  const caller = normalizedEmail(input?.callerEmail)
  if (!caller) return { allowed: false, reason: 'no_caller_email', message: TIMESHEET_EXPORT_NO_SIGN_IN_EMAIL_MESSAGE }
  const requested = normalizedEmail(input?.requested)
  if (requested && requested !== caller) {
    return { allowed: false, reason: 'not_caller', message: TIMESHEET_EXPORT_RECIPIENT_REFUSED_MESSAGE }
  }
  return { allowed: true, recipient: caller }
}

// MARK: - Why a sheet was left out

/**
 * Why Export left a signed sheet out, in plain words (display only). Every reason is the rulebook's own reading of the
 * sheet's change (`signedTimesheetBookingChanges` folded with late extras and the server's pay marker); the sentences
 * are rulebook messages. Nothing here decides whether a sheet may be exported — that stays `signedTimesheetActions`.
 */
export type TimesheetExportSkipReason =
  | 'bookingsChanged'
  | 'bookingsCounterSign'
  | 'bookingsSignOffAgain'
  | 'payChanged'
  | 'payCounterSign'
  | 'lateExtras'
  | 'signedEntriesChanged'
  /** Its signature was taken off, or the sheet itself is gone, after the export began. */
  | 'notSigned'
  | 'missing'

const NOT_EXPORTED = 'Not exported —'

/** "Not exported — " then the rulebook sentence, its first letter lower case. */
function notExported(message: string): string {
  return `${NOT_EXPORTED} ${message.charAt(0).toLowerCase()}${message.slice(1)}`
}

export const TIMESHEET_EXPORT_SKIP_MESSAGES: Readonly<Record<TimesheetExportSkipReason, string>> = Object.freeze({
  bookingsChanged: SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  bookingsCounterSign: notExported(SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE),
  // A snapshot gap (1.57.0) or the reviewer's own booking edits (1.74.0 / 1.76.0): the person did not sign again.
  bookingsSignOffAgain: `${NOT_EXPORTED} bookings changed since it was signed off; it is waiting for the line manager to sign it off again.`,
  payChanged: notExported(SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE),
  payCounterSign: notExported(SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE),
  lateExtras: TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  signedEntriesChanged: notExported(TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE),
  notSigned: 'Not exported: no longer signed.',
  missing: 'Not exported: the timesheet is no longer there.',
})

/**
 * The reason a sheet Export may not stamp was skipped. `sheet` is the stored sheet the change was read from (its
 * signatures and the reviewer's edits). A change that cannot be read reads as a booking change.
 */
export function timesheetExportSkipReason(change: TimesheetChanges | null | undefined, sheet?: SignedTimesheetSheet | null): TimesheetExportSkipReason {
  if (!change) return 'bookingsChanged'
  if (change.bookingsChanged === false) {
    // Only price work / expenses wait for the line manager. The rulebook picks the reviewer's prompt
    // (`timesheetChangesWithLateExtras`): signed entries changed (1.76.0), else late extras (1.54.0).
    return change.reviewerMessage === TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE ? 'signedEntriesChanged' : 'lateExtras'
  }
  const toLineManager = change.waitingFor === 'lineManager'
  if (timesheetChangeIsPayOnly(change)) return toLineManager ? 'payCounterSign' : 'payChanged'
  if (!toLineManager) return 'bookingsChanged'
  // Waiting for the line manager after a booking change: "counter-sign again" only when the person signed the new
  // bookings after the counter-signature; a snapshot gap or the reviewer's own edits read "sign it off again".
  if (change.snapshotGapOnly === true || timesheetSheetChangedByReviewer(sheet)) return 'bookingsSignOffAgain'
  const signedMs = timesheetTimestampMs(sheet?.operativeSignedAt)
  const managerMs = timesheetTimestampMs(sheet?.managerSignedAt)
  return signedMs != null && managerMs != null && signedMs > managerMs ? 'bookingsCounterSign' : 'bookingsSignOffAgain'
}

/** One line per reason, naming the people it covers, in a fixed order; in the short ones before the full stop. */
export function timesheetExportSkipLines(skipped: ReadonlyArray<{ name: string; reason: TimesheetExportSkipReason }>): string[] {
  const order = Object.keys(TIMESHEET_EXPORT_SKIP_MESSAGES) as TimesheetExportSkipReason[]
  return order
    .map((reason) => {
      const names = skipped.filter((row) => row.reason === reason).map((row) => row.name)
      if (names.length === 0) return ''
      const message = TIMESHEET_EXPORT_SKIP_MESSAGES[reason]
      const who = `(${names.join(', ')})`
      return reason === 'notSigned' || reason === 'missing' ? `${message.slice(0, -1)} ${who}.` : `${message} ${who}`
    })
    .filter(Boolean)
}

/** Left out because the person's pay record could not be read (`timesheetExportPayWait` holds Export while it loads). */
export const TIMESHEET_EXPORT_PAY_UNKNOWN_MESSAGE =
  "Not exported — their pay details couldn't be loaded; press Retry, then export again."

/** The message that refuses Download PDF of an exported sheet for `name`, or null when their pay is known. */
export function timesheetExportPayRefusal(status: TimesheetExportPayStatus | string, name: string): string | null {
  if (status === 'ready') return null
  if (status === 'loading') return `${name}'s pay details are still loading — try Download PDF again in a moment.`
  return `Couldn't load ${name}'s pay details, so their PDF can't be built yet. Press Retry, then download again.`
}

// MARK: - After an export, and downloading again

/** Where an exported sheet's PDF can be fetched again (the Exported tab rebuilds it from the saved snapshot). */
export const TIMESHEET_EXPORT_RECOVER_HINT = 'Open Exported to download any timesheet again.'

/** One pay run's export email (rulebook 1.134.0 row 10: one email per run). */
export type TimesheetExportEmailRunResult = { run: string; sent: boolean; count: number; reason?: string | null }

/** The people whose UTR and VAT number were asked for on the PDF and could not be read, in one line; '' for nobody. */
export function timesheetExportTaxNumbersUnreadText(names: ReadonlyArray<string> | null | undefined): string {
  return names && names.length > 0 ? `Tax numbers could not be read, so the PDF is without them: ${names.join(', ')}.` : ''
}

/**
 * The message after an export (review r318): what was exported, what was sent, what could not be sent and why —
 * never "Export failed." once anything was stamped. Review of #576: with one email per pay run (`emailRuns`), the runs
 * emailed and the runs that failed are listed apart, and `sentCount` counts only the PDFs of runs that were emailed.
 */
export function timesheetExportSummaryMessage(input: {
  stamped: ReadonlyArray<string>
  notSent: ReadonlyArray<string>
  emailProblem: string | null
  recipientEmail: string | null
  sentCount: number
  backupSkipped: ReadonlyArray<string>
  skipped: ReadonlyArray<string>
  stampError: string | null
  emailRuns?: ReadonlyArray<TimesheetExportEmailRunResult>
  /** Exported people whose tax numbers were asked for and could not be read (`timesheetExportTaxNumbersUnreadText`). */
  taxNumbersUnread?: ReadonlyArray<string> | null
}): string {
  const parts: string[] = []
  const n = input.stamped.length
  const runs = input.emailRuns ?? []
  const sentRuns = runs.filter((run) => run.sent)
  const failedRuns = runs.filter((run) => !run.sent)
  const sentCount = runs.length > 0 ? sentRuns.reduce((sum, run) => sum + run.count, 0) : input.sentCount
  if (n === 0) {
    parts.push(input.stampError ? `Nothing was exported (${input.stampError}).` : 'Nothing to export.')
  } else {
    parts.push(`${n} exported.`)
    if (runs.length > 1) {
      if (sentRuns.length > 0 && input.recipientEmail) {
        parts.push(`Sent: ${sentCount} emailed to ${input.recipientEmail} for filing (${sentRuns.map((run) => run.run).join(', ')}).`)
      }
    } else if (sentCount > 0 && !input.emailProblem && failedRuns.length === 0 && input.recipientEmail) {
      parts.push(`Sent: ${sentCount} emailed to ${input.recipientEmail} for filing.`)
    }
    const couldNot: string[] = [...input.notSent]
    for (const run of failedRuns) {
      couldNot.push(runs.length > 1 ? `the email for ${run.run} (${run.reason || 'email delivery failed'})` : `the email (${run.reason || 'email delivery failed'})`)
    }
    if (input.emailProblem) couldNot.push(`the email (${input.emailProblem})`)
    if (couldNot.length > 0) parts.push(`Couldn't send: ${couldNot.join(', ')}.`)
    if (input.stampError) parts.push(`Export stopped before the rest (${input.stampError}); try again for them.`)
    if (input.backupSkipped.length > 0) parts.push(`Storage backup skipped: ${input.backupSkipped.join(', ')}.`)
    const taxNumbers = timesheetExportTaxNumbersUnreadText(input.taxNumbersUnread)
    if (taxNumbers) parts.push(taxNumbers)
  }
  if (input.skipped.length > 0) parts.push(`Already exported, left as it was: ${input.skipped.join(', ')}.`)
  if (n > 0 && (input.notSent.length > 0 || input.emailProblem || failedRuns.length > 0 || input.stampError)) parts.push(TIMESHEET_EXPORT_RECOVER_HINT)
  return parts.join(' ')
}

/** Shown before Download PDF of an exported sheet that has no saved snapshot (review r318). */
export const TIMESHEET_EXPORT_REBUILT_CONFIRM =
  'This timesheet was exported before signed copies were kept, so this PDF is rebuilt from today\'s bookings and rates and may differ from the one sent at the time.'

/** The line printed on such a rebuilt PDF. */
export function timesheetExportRebuiltNote(dateText: string): string {
  return `Rebuilt on ${dateText} — may differ from the original export.`
}

/**
 * Review r318: whether Download PDF of an exported sheet rebuilds it from today's bookings, rates and working hours —
 * true only when the sheet has no saved snapshot (`weeklyReportOverride`, exported before signed copies were kept).
 * A sheet with a saved snapshot is drawn from it, exactly as exported.
 */
export function timesheetExportIsRebuilt(sheet: { weeklyReportOverride?: unknown } | null | undefined): boolean {
  return !sheet?.weeklyReportOverride
}
