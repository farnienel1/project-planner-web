/**
 * The Add / Edit price work and expense form (rulebook §8, Android launch P492): what the person typed → the entry the
 * sheet stores, or the words that say what is missing. Moved from web's form (`TimesheetPeriodPage` `ExtraForm`).
 *
 * The names offered under "Manager who agreed this" are `agreedManagerSuggestions` (1.43.0). The save checks the job
 * number and evidence again for everything the person touched (`timesheetSaveRefusal`).
 */
import { EXPENSE_EVIDENCE_REQUIRED_MESSAGE } from './claimEvidence'
import { typedMoney } from './typedMoney'
import { PAYE_CLAIM_AMOUNT_MESSAGE } from './payeClaims'
import { priceWorkJobNumberError } from './priceWorkJobNumber'
import { TIMESHEET_ENTRY_AMOUNT_MAX } from './timesheetAmountEdit'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'

export const TIMESHEET_UNTITLED_PRICE_WORK = 'Untitled price work'
export const TIMESHEET_UNTITLED_EXPENSE = 'Untitled expense'
/** Stored when nobody is named under "Manager who agreed this". */
export const TIMESHEET_AGREED_MANAGER_DEFAULT = 'Manager'
export const TIMESHEET_ENTRY_DATE_REQUIRED_MESSAGE = 'Choose a date.'
/** Owner decision 23 Dec: "Add end date" is ticked and no date is chosen. */
export const TIMESHEET_ENTRY_END_DATE_REQUIRED_MESSAGE = 'Choose an end date.'
export const TIMESHEET_ENTRY_AMOUNT_REQUIRED_MESSAGE = PAYE_CLAIM_AMOUNT_MESSAGE

/** An amount as typed (`typedMoney`: "£1,250.50"): above 0 and at most `TIMESHEET_ENTRY_AMOUNT_MAX`, else null. Not rounded. */
export function timesheetEntryAmount(typed: string | number | null | undefined): number | null {
  const { amount } = typedMoney(typed)
  return amount != null && amount > 0 && amount <= TIMESHEET_ENTRY_AMOUNT_MAX ? amount : null
}

function dayMs(dayKey: string | null | undefined, timeZone: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey ?? '').trim())
  if (!match) return null
  const probe = new Date(`${match[0]}T00:00:00Z`)
  if (Number.isNaN(probe.getTime()) || probe.getUTCDate() !== Number(match[3])) return null
  return dateFromDayKeyInZone(match[0], timeZone).getTime()
}

export type TimesheetEntryDraftInput = {
  kind: 'priceWork' | 'expense'
  /** The entry being edited keeps its id; the app makes one for a new entry (`NEW_DOCUMENT_ID_FORM`). */
  id: string
  title?: string | null
  details?: string | null
  jobNumber?: string | null
  /** As typed. */
  amount: string | number | null | undefined
  /** YYYY-MM-DD in the organisation's zone: an expense's date, or price work's start. */
  dateKey: string | null | undefined
  /** Price work: "Add end date" is ticked. */
  includeEndDate?: boolean | null
  endDateKey?: string | null
  /** Price work. */
  agreedManagerName?: string | null
  /** Uploaded evidence rows, kept as given. An expense needs at least one. */
  evidence?: ReadonlyArray<unknown> | null
  /** An older expense's stored receipt name, kept when it is edited. */
  receiptName?: string | null
  /** Added after the line manager signed (1.54.0): the row carries its `kind` and waits for a decision. */
  lateExtra?: boolean | null
  timeZone: string
}

export type TimesheetEntryDraftErrors = {
  jobNumber: string | null
  amount: string | null
  date: string | null
  endDate: string | null
  evidence: string | null
}

/**
 * 1.201.0: the day a new expense or price work line starts on, from the days that count on this person's timesheet
 * (`timesheetDaysForPerson`): today, else the last of them before today, else the first. It was always today, so a line
 * added to an earlier sheet, or by somebody who is PAYE by now, carried a day that pays nothing.
 */
export function timesheetEntryStartDayKey(input: { todayKey: string; dayKeys?: ReadonlyArray<string> | null }): string {
  const days = (Array.isArray(input?.dayKeys) ? input.dayKeys : []).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(String(key))).sort()
  return days.filter((key) => key <= input.todayKey).pop() ?? days[0] ?? input.todayKey
}

/**
 * `entry` with every date as epoch ms (the first instant of that day in the organisation's zone), or null with `error`,
 * the first thing missing in the form's order. `errors` says which field each message belongs under.
 */
export function timesheetEntryDraft(input: TimesheetEntryDraftInput): {
  entry: Record<string, unknown> | null
  error: string | null
  errors: TimesheetEntryDraftErrors
} {
  const priceWork = input.kind === 'priceWork'
  const typed = (value: string | null | undefined) => String(value ?? '').trim()
  const amount = timesheetEntryAmount(input.amount)
  const start = dayMs(input.dateKey, input.timeZone)
  const ends = priceWork && input.includeEndDate === true
  const end = ends ? dayMs(input.endDateKey, input.timeZone) : null
  const evidence = [...(input.evidence ?? [])]
  const errors: TimesheetEntryDraftErrors = {
    jobNumber: priceWork ? priceWorkJobNumberError(input.jobNumber) : null,
    amount: amount == null ? (typedMoney(input.amount).error ?? TIMESHEET_ENTRY_AMOUNT_REQUIRED_MESSAGE) : null,
    date: start == null ? TIMESHEET_ENTRY_DATE_REQUIRED_MESSAGE : null,
    endDate: ends && end == null ? TIMESHEET_ENTRY_END_DATE_REQUIRED_MESSAGE : null,
    evidence: !priceWork && evidence.length === 0 ? EXPENSE_EVIDENCE_REQUIRED_MESSAGE : null,
  }
  const error = errors.jobNumber ?? errors.amount ?? errors.date ?? errors.endDate ?? errors.evidence
  if (error) return { entry: null, error, errors }
  const entry: Record<string, unknown> = {
    ...(input.lateExtra === true ? { kind: input.kind } : {}),
    id: input.id,
    title: typed(input.title) || (priceWork ? TIMESHEET_UNTITLED_PRICE_WORK : TIMESHEET_UNTITLED_EXPENSE),
    details: typed(input.details),
    jobNumber: typed(input.jobNumber),
    ...(priceWork
      ? { agreedManagerName: typed(input.agreedManagerName) || TIMESHEET_AGREED_MANAGER_DEFAULT, startDate: start, endDate: end }
      : { date: start, receiptName: input.receiptName ?? null }),
    amount,
    evidence,
    managerDecision: input.lateExtra === true ? 'pending' : 'approved',
    managerRevisedAmount: null,
  }
  return { entry, error: null, errors }
}
