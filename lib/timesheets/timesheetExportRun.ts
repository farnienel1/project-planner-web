/**
 * Rulebook 1.43.0 (review r318): the order of a User Timesheets export, as one testable runner.
 *
 * 1. Prepare every sheet first (fresh read, snapshot built — rebuilt if frozen empty), checking the bookings gate
 *    before each person. Nothing is written in this pass, so a gate that closes stops the export with nobody stamped.
 * 2. Stamp the prepared sheets exported, one by one.
 * 3. Deliver (PDF, storage backup, email) every sheet that WAS stamped — also when a later stamp failed — and forget
 *    the cached exported history, so no sheet is ever left exported without its invoice.
 */

export type TimesheetExportPrepared<T> = { memberId: string; name: string; sheet: T }

export type TimesheetExportRunInput<M, T> = {
  members: ReadonlyArray<M>
  memberId: (member: M) => string
  memberName: (member: M) => string
  /** The bookings gate as it is now (re-read before each person). */
  gateReady: () => boolean
  /** Fresh read + built snapshot with `exportedAt`; `{ skip: 'exported' }` for a sheet already exported, `null` to leave out. */
  prepare: (member: M) => Promise<T | { skip: 'exported' } | null>
  /**
   * Stamps one sheet exported. 1.54.0 (third review of #337): `false` = not stamped and not an error (the sheet changed
   * since it was prepared — the caller names it); the export goes on with the next person.
   */
  stamp: (prepared: TimesheetExportPrepared<T>) => Promise<void | boolean>
  deliver: (stamped: ReadonlyArray<TimesheetExportPrepared<T>>) => Promise<void>
  forgetHistory: () => void
  /**
   * 17 Nov (owner: Export sat on "Sending timesheets…" long after the sheets were exported): when true the run returns
   * as soon as the stamps are written; delivery (PDFs, backups, the email) runs on and its promise is `delivery`.
   */
  deliverInBackground?: boolean
  /** How many sheets are read and prepared at once (default 4; each is read only, nothing is written). */
  prepareConcurrency?: number
}

export type TimesheetExportRunResult<T> = {
  stamped: Array<TimesheetExportPrepared<T>>
  /** Names of sheets already exported (left exactly as they are). */
  skipped: string[]
  /** Why the export stopped, or null. `gate` = nothing was stamped; `stamp` = some were, and were still delivered. */
  stopped: { reason: 'gate' | 'stamp'; error?: unknown } | null
  /** With `deliverInBackground`: the delivery still running (resolved when it is done); null when nothing to deliver. */
  delivery?: Promise<void> | null
}

function isSkip(value: unknown): value is { skip: 'exported' } {
  return Boolean(value && typeof value === 'object' && (value as { skip?: unknown }).skip === 'exported')
}

export async function runTimesheetExport<M, T>(input: TimesheetExportRunInput<M, T>): Promise<TimesheetExportRunResult<T>> {
  const prepared: Array<TimesheetExportPrepared<T>> = []
  const skipped: string[] = []
  const members = [...input.members]
  const width = Math.max(1, Math.floor(input.prepareConcurrency ?? 4))
  // 17 Nov: sheets are read and prepared a few at a time (reads only), in member order; the gate is checked before each.
  for (let index = 0; index < members.length; index += width) {
    const chunk = members.slice(index, index + width)
    if (!input.gateReady()) return { stamped: [], skipped, stopped: { reason: 'gate' } }
    const results = await Promise.all(chunk.map((member) => (input.gateReady() ? input.prepare(member) : Promise.resolve('gate' as const))))
    if (results.some((result) => result === 'gate')) return { stamped: [], skipped, stopped: { reason: 'gate' } }
    results.forEach((sheet, offset) => {
      const member = chunk[offset]
      if (sheet == null || sheet === 'gate') return
      if (isSkip(sheet)) {
        skipped.push(input.memberName(member))
        return
      }
      prepared.push({ memberId: input.memberId(member), name: input.memberName(member), sheet: sheet as T })
    })
  }
  // The gate once more after the last read, still before anything is written.
  if (prepared.length > 0 && !input.gateReady()) return { stamped: [], skipped, stopped: { reason: 'gate' } }
  const stamped: Array<TimesheetExportPrepared<T>> = []
  let stopped: TimesheetExportRunResult<T>['stopped'] = null
  for (const row of prepared) {
    try {
      const result = await input.stamp(row)
      if (result === false) continue
      stamped.push(row)
    } catch (error) {
      stopped = { reason: 'stamp', error }
      break
    }
  }
  if (stamped.length === 0) return { stamped, skipped, stopped, delivery: null }
  input.forgetHistory()
  if (input.deliverInBackground) {
    const delivery = input.deliver(stamped)
    return { stamped, skipped, stopped, delivery }
  }
  await input.deliver(stamped)
  return { stamped, skipped, stopped, delivery: null }
}

/**
 * Review of #363: `work` over `items` with at most `width` running at once; results in the order of `items` (never the
 * order they finished), so lists built from them (download links, attachments) are stable.
 */
export async function mapWithConcurrency<I, O>(items: ReadonlyArray<I>, width: number, work: (item: I, index: number) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array(items.length)
  const limit = Math.max(1, Math.floor(width))
  let next = 0
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await work(items[index], index)
    }
  })
  await Promise.all(lanes)
  return out
}

/** Where an exported sheet's PDF can be fetched again (the Exported tab rebuilds it from the saved snapshot). */
export const EXPORT_RECOVER_HINT = 'Open Exported to download any timesheet again.'

/** One pay run's export email (rulebook 1.134.0 row 10: one email per run). */
export type ExportEmailRunResult = { run: string; sent: boolean; count: number; reason?: string | null }

/**
 * The message after an export (review r318): what was exported, what was sent, what could not be sent and why —
 * never "Export failed." once anything was stamped. Review of #576: with one email per pay run (`emailRuns`), the runs
 * emailed and the runs that failed are listed apart, and `sentCount` counts only the PDFs of runs that were emailed.
 */
export function exportSummaryMessage(input: {
  stamped: ReadonlyArray<string>
  notSent: ReadonlyArray<string>
  emailProblem: string | null
  recipientEmail: string | null
  sentCount: number
  backupSkipped: ReadonlyArray<string>
  skipped: ReadonlyArray<string>
  stampError: string | null
  emailRuns?: ReadonlyArray<ExportEmailRunResult>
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
  }
  if (input.skipped.length > 0) parts.push(`Already exported, left as it was: ${input.skipped.join(', ')}.`)
  if (n > 0 && (input.notSent.length > 0 || input.emailProblem || failedRuns.length > 0 || input.stampError)) parts.push(EXPORT_RECOVER_HINT)
  return parts.join(' ')
}

/** Shown before Download PDF of an exported sheet that has no saved snapshot (review r318). */
export const EXPORT_REBUILT_CONFIRM =
  'This timesheet was exported before signed copies were kept, so this PDF is rebuilt from today\'s bookings and rates and may differ from the one sent at the time.'

/** The line printed on such a rebuilt PDF. */
export function exportRebuiltPdfNote(dateText: string): string {
  return `Rebuilt on ${dateText} — may differ from the original export.`
}

/**
 * Review r318: whether Download PDF of an exported sheet rebuilds it from today's bookings, rates and working hours —
 * true only when the sheet has no saved snapshot (`weeklyReportOverride`, exported before signed copies were kept).
 * A sheet with a saved snapshot is drawn from it, exactly as exported.
 */
export function exportedPdfIsRebuilt(sheet: { weeklyReportOverride?: unknown } | null | undefined): boolean {
  return !sheet?.weeklyReportOverride
}
