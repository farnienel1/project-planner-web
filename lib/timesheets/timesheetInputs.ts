/**
 * Whether the inputs a timesheet is priced from have loaded: the organisation settings (working-hours policy,
 * payment runs, zone) and the pay-rate history. Until both are `loaded`, sign-off, Generate invoice, export and
 * building `weeklyReportOverride` are blocked — a failed or slow load must never be priced as
 * `emptyDayRateHistory()` / `DEFAULT_PAYROLL_POLICY` / `DEFAULT_INVOICING` (rulebook §8: a failed history load is
 * never treated as empty).
 */
import { timesheetSnapshotReady } from '@/lib/canonical'

export type TimesheetInputLoad = 'loading' | 'loaded' | 'failed'

/**
 * Pay strip: the pay laid over the roster (`payProfilesStatusFor`) and the signed-in person's own pay
 * (`useOwnPayUser`) as one input of `timesheetInputsStatus`. Both are `ready` straight away while `privatePay` is off.
 */
export function payProfilesInputLoad(
  roster: 'loading' | 'ready' | 'failed',
  own: 'loading' | 'ready' | 'failed'
): TimesheetInputLoad {
  if (roster === 'failed' || own === 'failed') return 'failed'
  if (roster === 'ready' && own === 'ready') return 'loaded'
  return 'loading'
}

/** The pay status of one listed sheet: the person's, or `failed` when a day on the sheet is on no calendar (no figures, no export). */
export function sheetPayStatus<S extends string>(draft: { datesUnread?: true } | null | undefined, person: S): S | 'failed' {
  return draft?.datesUnread ? 'failed' : person
}

/** 1.43.0: the period page could not check the person's earlier timesheets; nothing is saved until a Retry loads it. */
export const TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE = "Couldn't check older timesheets — try again."

export type TimesheetInputsState = {
  ready: boolean
  failed: boolean
  message: string | null
  retry: () => void
}

export const TIMESHEET_INPUTS_LOADING_MESSAGE = 'Loading pay settings and rate history…'
export const TIMESHEET_INPUTS_FAILED_MESSAGE =
  'Could not load the pay settings or pay-rate history, so this timesheet cannot be signed, invoiced or exported yet.'

export function timesheetInputsStatus(input: {
  details: TimesheetInputLoad
  history: TimesheetInputLoad
  /**
   * Pay strip: the pay laid over the roster and the signed-in person's own pay (`payProfilesInputLoad`). Missing is
   * loaded (callers that hold no roster).
   */
  payProfiles?: TimesheetInputLoad
}): { ready: boolean; failed: boolean; message: string | null } {
  const payProfiles = input.payProfiles ?? 'loaded'
  if (input.details === 'failed' || input.history === 'failed' || payProfiles === 'failed') {
    return { ready: false, failed: true, message: TIMESHEET_INPUTS_FAILED_MESSAGE }
  }
  if (input.details === 'loaded' && input.history === 'loaded' && payProfiles === 'loaded') {
    return { ready: true, failed: false, message: null }
  }
  return { ready: false, failed: false, message: TIMESHEET_INPUTS_LOADING_MESSAGE }
}

/** A ready state for callers that already hold loaded inputs (tests, other screens). */
export const TIMESHEET_INPUTS_READY: TimesheetInputsState = { ready: true, failed: false, message: null, retry: () => {} }

/** Thrown by a save that would build or write pay figures before the inputs loaded. */
export class TimesheetInputsNotReadyError extends Error {
  constructor(message: string = TIMESHEET_INPUTS_FAILED_MESSAGE) {
    super(message)
    this.name = 'TimesheetInputsNotReadyError'
  }
}

/**
 * Rulebook 1.43.0 (`timesheetSnapshotReady`): the pay inputs AND the period's bookings, as one state for every screen
 * that signs, counter-signs, invoices or exports a sheet (each builds or stamps `weeklyReportOverride`). `bookingsLoaded`
 * is a server answer of the booking listeners' whole query (the stores' `coverage`), never cached or partial rows.
 */
export function withBookingsGate(
  inputs: TimesheetInputsState,
  bookings: { bookingsLoaded: boolean; bookingsFailed?: boolean }
): TimesheetInputsState {
  if (!inputs.ready) return inputs
  const snapshot = timesheetSnapshotReady({
    bookingsLoaded: bookings.bookingsLoaded,
    bookingsFailed: bookings.bookingsFailed === true,
    payProfileLoaded: true,
    rateHistoryLoaded: true,
  })
  return snapshot.ready ? inputs : { ready: false, failed: snapshot.failed, message: snapshot.message, retry: inputs.retry }
}

/** 1.43.0 (review r318): Export stops before the next person when the bookings gate closes mid-export. */
export const EXPORT_STOPPED_MESSAGE = 'Export stopped: the bookings are reloading. Try again in a moment.'
