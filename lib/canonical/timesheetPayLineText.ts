/**
 * Rulebook 1.142.0 (Android P235): how a timesheet pay line reads: "0.94 days × £225.00/day = £211.76",
 * "6h × 1.5 = 9h · 9h × £26.47/h (rounded) = £238.24 (£225.00/day ÷ 8.5h)". Words only: the amount is the one given, never
 * worked out here. Moved unchanged from web `lib/timesheets/payBasis.ts` (`quantityText`, `payLineDisplay`,
 * `isClockSpanLabel`), `lib/weekly-report/weeklyReportPayroll.ts` (`signedLabourSlice`),
 * `lib/timesheets/timesheetPayrollCollector.ts` (`timesheetRateAnnotation`, `timesheetHoursRateLine`,
 * `timesheetLabourDetails`) and `lib/timesheets/timesheetExport.ts` (`signedOverrideDetails`).
 */
import { liveDayRateOvertimeText, signedDayRateOvertimeText } from './dayRateOvertimeText'
import { formatMoney } from './money'
import { orgDayHours, roundPennies, type PayBasis } from './payRate'
import { multipliedHoursText, parseMultipliedHoursText, timesheetLineClockText } from './payrollHours'

/** Organisation money (`formatMoney`), a value that is not a number as 0. */
function moneyText(amount: number, currencyCode?: string | null): string {
  return formatMoney(Number(amount) || 0, currencyCode)
}

/** "0.94 days", "1.00 day", "3.00 hours". */
export function payLineQuantityText(quantity: number, unit: 'hours' | 'days') {
  const number = Number(quantity).toFixed(2)
  if (unit === 'hours') return Math.abs(quantity - 1) < 0.001 ? `${number} hour` : `${number} hours`
  return Math.abs(quantity - 1) < 0.001 ? `${number} day` : `${number} days`
}

/**
 * Whether the sum a pay line prints comes to the amount it prints: the exact quantity × the rate (an overtime line's rate
 * holds its multiplier) rounds to it. An amount the line manager changed usually does not. True without a rate: no sum.
 */
function paySumAddsUp(quantity: number, rate: number | null, pay: number): boolean {
  return rate == null || Math.abs(quantity * rate - roundPennies(pay)) < 0.005 + 1e-6
}

export function payLineDisplay({
  payBasis,
  paidHours,
  standardDayHours,
  rate,
  pay,
  isOvertime = false,
  otMultiplier = null,
  currencyCode = null,
  clockHours = null,
  breakHours = null,
  baseRate = null,
}: {
  payBasis?: string | null
  paidHours: number
  standardDayHours: number
  rate: number | null
  pay: number
  isOvertime?: boolean
  otMultiplier?: number | null
  currencyCode?: string | null
  /**
   * Rulebook 1.20.3: the clock hours at the multiplier and the unpaid break taken off them as plain hours
   * (`payrollMultipliedHours`). With a break, the line shows "6.5h × 2 − 0.5h break = 12.5h" (`multipliedHoursText`)
   * at the base rate — never the back-calculated `paidHours` ("6.25h × 2"). `rate` is still the multiplied OT rate
   * the line was priced with; `pay` is shown as given, so no total changes.
   */
  clockHours?: number | null
  breakHours?: number | null
  /**
   * Rulebook 1.67.0: the person's own rate (never multiplied), so the hourly rate shown is exactly `dayRate ÷ divisor`
   * rounded to pennies. Missing: the older wording (a rate is never worked out backwards).
   */
  baseRate?: number | null
}) {
  const standard = orgDayHours(standardDayHours)
  const hourly = payBasis === 'hourly'
  const unit = hourly ? 'hours' : 'days'
  const quantity = hourly ? paidHours : paidHours / standard
  const kind = hourly ? 'Hourly' : 'Day'
  let rateType = kind
  if (isOvertime) {
    const ot =
      otMultiplier == null
        ? 'OT'
        : Number.isInteger(otMultiplier)
          ? `OT x${otMultiplier}`
          : `OT x${Number(otMultiplier).toFixed(1)}`
    rateType = `${kind} ${ot}`
  }
  const multiplier = Number(otMultiplier) > 0 ? Number(otMultiplier) : 1
  // Rulebook 1.67.0 (review of #378, S1): only with the person's own rate (`baseRate`) — never a rate worked out
  // backwards from the multiplied rate or an amount.
  if (isOvertime && !hourly && rate != null && Number(otMultiplier) > 0 && Number(baseRate) > 0) {
    // Rulebook 1.67.0 §8 (owner decision 17 Nov): a day-rate overtime line reads in hours —
    // "6h × 1.5 = 9h · 9h × £26.47/h (rounded) = £238.24 (£225.00/day ÷ 8.5h)" — never a multiplied day rate.
    // The rule is the rulebook's `liveDayRateOvertimeText`: shown only when the line's amount is exactly what
    // `payForHours` pays for the hours, the person's own day rate and divisor shown; otherwise null and the older
    // wording below. The amount never depends on the text.
    const calc = liveDayRateOvertimeText(
      { paidHours, clockHours, breakHours, multiplier, dayRate: Number(baseRate), dayRateHours: standard, amount: pay },
      { currency: currencyCode ?? null }
    )
    if (calc) {
      return { rateType, quantityText: calc.hoursText, rateText: calc.rateText, equation: calc.text, pay: roundPennies(pay), addsUp: true }
    }
  }
  if (isOvertime && Number(breakHours) > 0 && Number(clockHours) > 0) {
    // 1.20.3: clock hours × N, then the break as plain hours; the quantity is the hours that pays, at the base rate.
    const hoursText = multipliedHoursText({ clockHours: Number(clockHours), multiplier, breakHours: Number(breakHours) })
    const equivalent = Math.max(0, Number(clockHours) * multiplier - Number(breakHours))
    const baseRate = rate == null ? null : rate / multiplier
    const baseRateText = baseRate == null ? '' : `${moneyText(baseRate, currencyCode)}${hourly ? '/hr' : '/day'}`
    const qty = hourly ? hoursText : `${hoursText} = ${payLineQuantityText(equivalent / standard, 'days')}`
    const equation = baseRateText ? `${qty} × ${baseRateText} = ${moneyText(pay, currencyCode)}` : `${qty} = ${moneyText(pay, currencyCode)}`
    const addsUp = paySumAddsUp(hourly ? equivalent : equivalent / standard, baseRate, pay)
    return { rateType, quantityText: qty, rateText: baseRateText, equation, pay: roundPennies(pay), addsUp }
  }
  const rateText = rate == null ? '' : `${moneyText(rate, currencyCode)}${hourly ? '/hr' : '/day'}`
  const qty = payLineQuantityText(quantity, unit)
  const equation = rateText ? `${qty} × ${rateText} = ${moneyText(pay, currencyCode)}` : `${qty} = ${moneyText(pay, currencyCode)}`
  return { rateType, quantityText: qty, rateText, equation, pay: roundPennies(pay), addsUp: paySumAddsUp(quantity, rate, pay) }
}

/**
 * Rulebook §8: what a row of the timesheet PDF says beside its amount: the clock span, then the sum, or "1.00 day ·
 * £225.00/day" when the sum does not come to the row's amount (never "1.00 day × £225.00/day = £200.00"). The amount has
 * its own column. Pay for no hours has neither a quantity nor a rate to show.
 */
function payLineDocumentText(details: string | null | undefined, paidHours: number, pay: number, figures: string): string {
  // 1.43.0: only the clock part of the details (`timesheetLineClockText`), so the multiplied text is not shown twice.
  const clock = timesheetLineClockText(details)
  const words = paidHours > 0 || roundPennies(pay) === 0 ? figures : ''
  return [isClockSpanLabel(clock) ? clock : '', words].filter(Boolean).join(' · ')
}

function payLineFiguresText(shown: ReturnType<typeof payLineDisplay>): string {
  return shown.addsUp ? shown.equation : `${shown.quantityText} · ${shown.rateText}`
}

/** Whether a line's details hold clock times ("07:30–14:00"), not a slot name ("FULL DAY"). */
export function isClockSpanLabel(details: string): boolean {
  return /\d{1,2}:\d{2}/.test(details)
}

/** A labour line as the weekly report and the timesheet document read it. */
export type LabourPaySlice = {
  payBasis: PayBasis
  isOvertime: boolean
  otMultiplier: number | null
  rate: number | null
  paidHours: number
  pay: number
  isPaye: boolean
  /**
   * Rulebook 1.19.0: the standard paid day in effect on the slice's day (`effectivePayrollTimePolicy`), so day units are
   * shown against that day's rules. Missing → the caller's standard day.
   */
  standardDayHours?: number
  /**
   * Rulebook 1.20.3 (display only): an overtime slice's clock hours at the multiplier and the unpaid break taken off
   * them as plain hours (`payrollMultipliedHours`). Set only when a break was taken off; summed when slices merge.
   */
  clockHours?: number
  breakHours?: number
}

/** `isPaye` is `employmentTypeOnDay` for the line's day; a PAYE line keeps its hours and shows no pay (`reportPayCell`). */
export function signedLabourSlice(line: {
  paidHours: number
  days: number
  amount: number
  isOvertime: boolean
  payBasis?: string | null
  otMultiplier?: number | null
  details?: string | null
}, standardHours: number, otMultiplier: number | null, isPaye = false): LabourPaySlice {
  const payBasis: PayBasis = line.payBasis === 'hourly' ? 'hourly' : 'day'
  // Rulebook 1.44.0 §8: a signed line is never re-priced, and neither is how it reads. A day-rate line shows its stored
  // days (`days`, worked out at signing on the paid day of that time) and the rate that gives its signed amount — its own
  // paid day is `paidHours / days`, never today's (`standardHours`). Today's day is used only for a line that stored no
  // days or hours (older data).
  const signedDay =
    payBasis === 'day' && Number(line.days) > 0.0001 && Number(line.paidHours) > 0 ? Number(line.paidHours) / Number(line.days) : null
  const standard = signedDay ?? orgDayHours(standardHours)
  const paidHours = line.paidHours > 0 ? line.paidHours : payBasis === 'day' ? line.days * standard : 0
  const quantity = payBasis === 'hourly' ? paidHours : paidHours / standard
  const rate = quantity > 0.0001 ? roundPennies(line.amount / quantity) : 0
  const storedMultiplier = line.otMultiplier != null ? line.otMultiplier : line.isOvertime ? otMultiplier : null
  const parsed = line.isOvertime ? parseMultipliedHoursText(line.details) : null
  const signedBreak = parsed && parsed.breakHours > 0 ? parsed : null
  return {
    payBasis,
    isOvertime: line.isOvertime,
    otMultiplier: line.isOvertime ? storedMultiplier : null,
    rate,
    paidHours,
    pay: isPaye ? 0 : roundPennies(line.amount),
    isPaye,
    standardDayHours: standard,
    // 1.20.3: a signed overtime line with a break keeps its clock hours and break for display (from its stored text).
    ...(line.isOvertime && signedBreak ? { clockHours: signedBreak.clockHours, breakHours: signedBreak.breakHours } : {}),
  }
}

/** A live labour line as its words need it (`TimesheetPayrollLine`). */
export type TimesheetPayLineInput = {
  details: string
  paidHours: number
  payrollBasis: string
  dayRate: number
  hourlyRate?: number | null
  standardDayHours: number
  otMultiplier?: number | null
  otClockHours?: number
  otBreakHours?: number
  otBaseRate?: number
  amount: number
  isPayeDay: boolean
  isOvertimeLine: boolean
  hasRate: boolean
  /** `TimesheetPayrollLine.rateMissing`: a person of another company who has no rate here on the day. */
  rateMissing?: boolean
}

/** What a line of a person of another company says while this company has no rate for them, as the Weekly report does. */
export const TIMESHEET_RATE_NOT_SET_TEXT = 'Rate not set'

export function timesheetRateAnnotation(line: TimesheetPayLineInput, currencyCode?: string): string {
  if (line.isPayeDay) return 'PAYE'
  if (!line.hasRate) return 'rate not set'
  if (line.payrollBasis === 'hourly') return `${formatMoney(line.hourlyRate ?? 0, currencyCode)}/hr`
  return `${formatMoney(line.dayRate, currencyCode)}/day`
}

/** The live line's figures as `payLineDisplay` words them. */
function liveLineDisplay(line: TimesheetPayLineInput, currencyCode?: string) {
  // 1.44.0: every line carries the paid day in effect on its own day (`weekdayPaidHours`, set by the collector).
  const standard = orgDayHours(line.standardDayHours)
  const hourly = line.payrollBasis === 'hourly'
  const rate = !line.hasRate ? null : hourly ? (line.hourlyRate ?? 0) : line.dayRate
  return payLineDisplay({
    payBasis: hourly ? 'hourly' : 'day',
    paidHours: line.paidHours,
    standardDayHours: standard,
    rate,
    pay: line.amount,
    isOvertime: line.isOvertimeLine,
    otMultiplier: line.otMultiplier ?? null,
    currencyCode,
    clockHours: line.otClockHours ?? null,
    breakHours: line.otBreakHours ?? null,
    baseRate: line.otBaseRate ?? null,
  })
}

/** A line with no sum of its own: a PAYE day, or a person of another company who has no rate here (owner, 26 Dec). */
function liveLineWithoutSum(line: TimesheetPayLineInput, currencyCode?: string): string | null {
  if (line.isPayeDay) return `${payLineQuantityText(line.paidHours, 'hours')} = ${formatMoney(0, currencyCode)}`
  if (line.rateMissing === true) return `${liveLineDisplay(line, currencyCode).quantityText} · ${TIMESHEET_RATE_NOT_SET_TEXT}`
  return null
}

/** Whether the live line's quantity and rate make the line's amount, so its sum can be printed (`timesheetLabourDetails`). */
export function timesheetLineSumAddsUp(line: TimesheetPayLineInput): boolean {
  if (line.isPayeDay) return roundPennies(line.amount) === 0
  return line.rateMissing === true || liveLineDisplay(line).addsUp
}

export function timesheetHoursRateLine(line: TimesheetPayLineInput, currencyCode?: string): string {
  return liveLineWithoutSum(line, currencyCode) ?? liveLineDisplay(line, currencyCode).equation
}

/**
 * The live line in the timesheet PDF. Clock span may sit beside the equation. A slot name such as FULL DAY is not the
 * quantity. The sum only when it comes to the line's amount (`payLineDocumentText`).
 */
export function timesheetLabourDetails(line: TimesheetPayLineInput, currencyCode?: string): string {
  // Signed with pay, on a day that is PAYE by now: the hours alone, never "= £0.00" beside that pay.
  const figures =
    line.isPayeDay && !timesheetLineSumAddsUp(line)
      ? payLineQuantityText(line.paidHours, 'hours')
      : (liveLineWithoutSum(line, currencyCode) ?? payLineFiguresText(liveLineDisplay(line, currencyCode)))
  return payLineDocumentText(line.details, line.paidHours, line.amount, figures)
}

/** A signed copy's labour line as `signedTimesheetLineDetails` reads it. */
export type SignedTimesheetLineInput = Parameters<typeof signedTimesheetLineWords>[0]

/**
 * A signed copy's labour line in words. Its amount and hours are the stored ones, never re-priced.
 */
export function signedTimesheetLineDetails(line: SignedTimesheetLineInput, standardDayHours: number, currencyCode?: string): string {
  return signedTimesheetLineWords(line, standardDayHours, currencyCode).details
}

/**
 * Rulebook §8: an edited signed line as it was worked, so its words never hold a quantity or a rate nobody had. An edit of
 * the amount alone keeps the line's hours and scales its stored days to the new amount ("0.97 days"), so the days it had
 * are its hours in the paid day of its own day (`dayHours`), and the amount it had follows from the scaling. Null when the
 * copy does not say (before 1.46.0 no review was recorded; no pay basis, no rate at the time, days cut to pennies): only
 * the hours are sure then.
 * Edit hours stores the hours and pay of each part, so its line is as it was worked already.
 */
function signedLineAsWorked(line: SignedTimesheetLineInput, dayHours: number): { line: SignedTimesheetLineInput; amountOnly: boolean } | null {
  if (line.decision !== 'edited') return { line, amountOnly: false }
  const days = Number(line.paidHours) / dayHours
  const share = Number(line.days) / days
  if (!line.payBasis || !(days > 0) || !(share > 0)) return null
  // `payrollLineReviewKey`: decision | amount | standard hours | overtime hours | …
  const [decision, , standardHours, overtimeHours] = String(line.appliedReviewKey ?? '').split('|')
  const unscaled = Math.abs(share - 1) < 1e-6
  if (line.reviewPartOf || standardHours || overtimeHours) return unscaled ? { line, amountOnly: false } : null
  const amount = line.amount / share
  if (decision !== 'edited' || unscaled || !(amount > 0) || Math.abs(amount - roundPennies(amount)) > 1e-6) return null
  return { line: { ...line, days, amount: roundPennies(amount) }, amountOnly: true }
}

/**
 * `signedTimesheetLineDetails`; whether they hold the sum of the line's amount; and, for an amount changed at signing, the
 * amount the line had before (null when its figures do not say).
 */
export function signedTimesheetLineWords(
  signed: {
    paidHours: number
    days: number
    amount: number
    isOvertime: boolean
    payBasis?: string | null
    /** The multiplier stored on the signed line (1.46.0 snapshots), when any. */
    otMultiplier?: number | null
    /** Rulebook 1.67.0: the day rate and divisor stored at signing, when any (never worked out from the amount). */
    otBaseDayRate?: number | null
    otDayRateHours?: number | null
    decision?: string | null
    /** 1.46.0: the review the line was signed with, and the line an Edit hours part came from. */
    appliedReviewKey?: string | null
    reviewPartOf?: string | null
    details?: string
  },
  standardDayHours: number,
  currencyCode?: string
): { details: string; addsUp: boolean; amountBefore: number | null } {
  const words = (figures: string, paidHours: number, addsUp: boolean, amountBefore: number | null = null) => ({
    details: payLineDocumentText(signed.details, paidHours, signed.amount, figures),
    addsUp,
    amountBefore,
  })
  // Rulebook 1.67.0 §8 (review of #378, S1): a signed day-rate overtime line reads in hours only from the day rate and
  // divisor stored at signing, when its stored amount is exactly what they pay (`signedDayRateOvertimeText`). Never a
  // rate worked out backwards from the signed amount; any other signed line keeps the older wording below.
  try {
    const calc = signedDayRateOvertimeText(signed, { currency: currencyCode ?? null })
    if (calc) return words(calc.text, signed.paidHours, true)
  } catch {
    // The older wording; the amount is the stored one either way.
  }
  const standard = orgDayHours(standardDayHours)
  const worked = signedLineAsWorked(signed, standard)
  const line = worked?.line ?? signed
  // 1.20.3: a signed overtime line with a break shows "6.5h × 2 − 0.5h break = 12.5h" as a live line does
  // (`parseMultipliedHoursText` on its stored text); other signed lines are shown as before.
  const parsed = line.isOvertime ? parseMultipliedHoursText(line.details) : null
  const slice = signedLabourSlice(line, standard, parsed?.multiplier ?? 1)
  const withBreak = Number(slice.breakHours) > 0
  const shown = payLineDisplay({
    payBasis: worked ? slice.payBasis : 'hourly',
    paidHours: slice.paidHours,
    // 1.44.0 §8: the signed line's own paid day (stored days), never today's.
    standardDayHours: slice.standardDayHours ?? standard,
    rate: worked ? slice.rate : null,
    pay: slice.pay,
    currencyCode,
    ...(withBreak
      ? { isOvertime: true, otMultiplier: slice.otMultiplier, clockHours: slice.clockHours ?? null, breakHours: slice.breakHours ?? null }
      : {}),
  })
  if (!worked) return words(shown.quantityText, Number(signed.paidHours) || 0, false)
  if (worked.amountOnly) return words(payLineFiguresText({ ...shown, addsUp: false }), slice.paidHours, false, line.amount)
  // The rate here is worked back from the amount and shown in pennies. Signed overtime at a rate that ends in half a penny
  // (£18.75 × 1.5) keeps its sum: the check is made with the person's own rate in pennies and the multiplier.
  const multiplier = Number(slice.otMultiplier) > 0 ? Number(slice.otMultiplier) : 1
  const units = (slice.payBasis === 'hourly' ? slice.paidHours : slice.paidHours / (slice.standardDayHours ?? standard)) * multiplier
  const addsUp = shown.addsUp || (units > 0.0001 && paySumAddsUp(units, roundPennies(slice.pay / units), slice.pay))
  return words(payLineFiguresText({ ...shown, addsUp }), slice.paidHours, addsUp)
}
