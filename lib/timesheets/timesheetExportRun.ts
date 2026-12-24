/**
 * Rulebook 1.43.0 (review r318): the order of a User Timesheets export, as one testable runner.
 *
 * 1. Prepare every sheet first (fresh read, snapshot built — rebuilt if frozen empty), checking the bookings gate
 *    before each person. Nothing is written in this pass, so a gate that closes stops the export with nobody stamped.
 * 2. Stamp the prepared sheets exported, one by one, each from the stored sheet as it stands then.
 * 3. Deliver (PDF, storage backup, email) every sheet that WAS stamped, as it was stamped — also when a later stamp failed — and forget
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
   * Stamps one sheet exported and answers with it as stamped (`{ sheet }`): that copy is delivered, never the prepared
   * one, because the sheet can change in between. 1.54.0 (third review of #337): `false` = not stamped and not an error
   * (the sheet changed since it was prepared — the caller names it); the export goes on with the next person.
   * `{ skip: 'exported' }` = a newer version took its place, left as it was and named with the sheets already exported.
   */
  stamp: (prepared: TimesheetExportPrepared<T>) => Promise<void | boolean | { sheet: T } | { skip: 'exported' }>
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
  /** Names of sheets already exported or replaced by a newer version (left exactly as they are). */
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
      if (isSkip(result)) {
        skipped.push(row.name)
        continue
      }
      stamped.push(result && typeof result === 'object' ? { ...row, sheet: result.sheet } : row)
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

/** Rulebook 1.142.0 (P235): the words after an export and on a rebuilt PDF moved into `lib/canonical/timesheetExport.ts`. */
export {
  TIMESHEET_EXPORT_RECOVER_HINT as EXPORT_RECOVER_HINT,
  TIMESHEET_EXPORT_REBUILT_CONFIRM as EXPORT_REBUILT_CONFIRM,
  timesheetExportIsRebuilt as exportedPdfIsRebuilt,
  timesheetExportRebuiltNote as exportRebuiltPdfNote,
  timesheetExportSummaryMessage as exportSummaryMessage,
  type TimesheetExportEmailRunResult as ExportEmailRunResult,
} from '@/lib/canonical/timesheetExport'
