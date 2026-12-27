/**
 * Rulebook 1.51.0 §7 (Q3, Q4f), 1.143.0 (P236): the Weekly report's sections as text cells — the one table builder the
 * screen and every export (PDF, print, Excel) draw on every platform, so all show exactly the same rows — and the words
 * around them: file name, period, generated time, the Excel sheet's rows and the checks before Generate Report. The
 * figures are `weeklyReportFigures`; this file only words them. Moved unchanged from web `lib/weekly-report`.
 */

import { formatMoney } from './money'
import { partsInZone } from '../orgTime/zoneTime'
import { englishInstantDayText } from './englishText'
import { zoneOrLondon } from './dayKeys'
import { paymentRunPeriodText } from './timesheetExportDelivery'
import { canOpenWeeklyReport } from './permissionLevels'
import { PAY_HIDDEN_NOTE } from './reportPay'
import { WEEKLY_REPORT_PAY_COLUMNS, weeklyReportDaysText, weeklyReportPaySummaryNote } from './weeklyReportPay'
import type { WeeklyReportFigures } from './weeklyReportData'

export type WeeklyReportSectionKey =
  | 'warnings'
  | 'approvedClashes'
  | 'project'
  | 'allProjects'
  | 'subContractors'
  | 'annualLeave'
  | 'managerSchedule'
  | 'payeOvertime'
  | 'priceWork'
  | 'expenses'
  | 'paySummary'

export type WeeklyReportSectionTone = 'good' | 'warn' | 'total' | null

export type WeeklyReportSection = {
  key: WeeklyReportSectionKey
  title: string
  columns: string[]
  rows: string[][]
  /** The indexes in `rows` drawn as totals (bold). */
  totalRows: number[]
  /** Shown instead of the table when `rows` is empty. */
  empty: string
  /** Relative column widths (PDF). */
  weights?: number[]
  /** Per row: `warn` for an amber check line, `good` for a ticked one, `total` for a total row. */
  tones?: WeeklyReportSectionTone[]
  /** A note under the table (pay hidden, days rounded; whose details could not be read). */
  note?: string
}

/** What the sections are worded from: `weeklyReportFigures`, or an app's own copy of those figures. */
export type WeeklyReportSectionFigures = Omit<
  WeeklyReportFigures,
  'range' | 'periodText' | 'timeZone' | 'pricedUserIds' | 'pricedCatalogueOperativeIds'
>

/** Header and rows of the Approved clashes section. */
export const APPROVED_CLASH_HEADERS = ['Date', 'Priority', 'Type', 'Person', 'Detail']

export const WEEKLY_REPORT_SECTION_ICONS: Record<WeeklyReportSectionKey, string> = {
  warnings: '⚠',
  approvedClashes: '✅',
  project: '🏗',
  allProjects: '🏗',
  subContractors: '🔧',
  annualLeave: '🌴',
  managerSchedule: '📅',
  payeOvertime: '⏱️',
  priceWork: '🧱',
  expenses: '🧾',
  paySummary: '💷',
}

/** 1.201.0: PAYE people's normal days are left out by decision, so "No project bookings" was untrue where only they were booked. */
export const NO_PROJECT_HOURS_TEXT = "No project hours to list. PAYE people's normal days are not listed."

const fixed = (value: number) => value.toFixed(2)
const hours = (value: number) => `${Math.round(value * 100) / 100}h`

export function weeklyReportSections(data: WeeklyReportSectionFigures): WeeklyReportSection[] {
  const money = (amount: number) => formatMoney(amount, data.currencyCode)
  const sections: Array<Omit<WeeklyReportSection, 'totalRows'>> = []

  sections.push({
    key: 'warnings',
    title: 'Warnings Summary',
    columns: ['Status', 'Priority', 'Type', 'Date', 'Description', 'Detail', 'For'],
    rows: data.warnings.map((row) => [row.status, row.priority, row.type, row.date, row.description, row.detail, row.forPerson]),
    empty: 'No warnings in period',
    weights: [0.7, 0.7, 1.1, 0.9, 1.2, 3.4, 1.2],
    ...(data.unreadNotice ? { note: data.unreadNotice } : {}),
  })

  sections.push({
    key: 'approvedClashes',
    title: 'Approved clashes',
    columns: APPROVED_CLASH_HEADERS,
    rows: (data.approvedClashes ?? []).map((row) => [row.date, row.priority, row.type, row.person, row.detail]),
    empty: 'No clashes approved in this period',
    weights: [0.9, 0.7, 1.1, 1.2, 4],
  })

  // Q4a: paid hours and paid days (the Pay Summary's figures), never booked-day units.
  const projectHeaders = ['Project', 'Job No.', 'Person', 'Trade', 'Role', 'Hours', 'Paid days']
  for (const group of data.projectGroups) {
    sections.push({
      key: 'project',
      title: `Project Breakdown — ${group.projectName}`,
      columns: projectHeaders,
      rows: [
        ...group.rows.map((row) => [group.projectName, group.jobNumber, row.person, row.trade, row.role, hours(row.hours), fixed(row.days)]),
        ['', '', '', '', 'Project Total', hours(group.projectHours), fixed(group.projectTotal)],
      ],
      empty: 'No project bookings',
      tones: [...group.rows.map(() => null), 'total'],
    })
  }
  if (data.projectGroups.length === 0) {
    sections.push({ key: 'project', title: 'Project Breakdown', columns: projectHeaders, rows: [], empty: NO_PROJECT_HOURS_TEXT })
  }
  sections.push({
    key: 'allProjects',
    title: 'All Project Work',
    columns: ['', 'Hours', 'Paid days'],
    rows: [['All Project Work', hours(data.allProjectHoursTotal ?? 0), fixed(data.allProjectWorkTotal)]],
    empty: NO_PROJECT_HOURS_TEXT,
    tones: ['total'],
  })

  sections.push({
    key: 'subContractors',
    title: 'Sub Contractors',
    columns: ['Project', 'Job No.', 'Sub Contractor', 'People', 'Type', 'Time', 'Days'],
    rows: data.subContractorRows.length
      ? [
          ...data.subContractorRows.map((row) => [row.projectName, row.jobNumber, row.subContractor, row.people || '—', row.type, row.time, fixed(row.days)]),
          ['', '', '', '', '', 'Sub Contractor total', fixed(data.subContractorTotal)],
        ]
      : [],
    empty: 'No sub contractor bookings in this period',
    tones: [...data.subContractorRows.map(() => null), 'total'],
  })

  sections.push({
    key: 'annualLeave',
    title: 'Annual Leave',
    columns: ['Person', 'Role', 'Days', 'Type'],
    rows: data.annualLeaveRows.length
      ? [...data.annualLeaveRows.map((row) => [row.person, row.role, fixed(row.days), row.type]), ['', 'Annual Leave Total', fixed(data.annualLeaveTotal), '']]
      : [],
    empty: 'No annual leave in this period',
    tones: [...data.annualLeaveRows.map(() => null), 'total'],
  })

  sections.push({
    key: 'managerSchedule',
    title: 'Manager / Admin Additional Schedule',
    columns: ['Person', 'Role', 'Location', 'Time', 'Hours', 'Paid days'],
    rows: data.managerScheduleRows.length
      ? [
          ...data.managerScheduleRows.map((row) => [row.person, row.role, row.location, row.time, hours(row.hours), fixed(row.days)]),
          ['', '', '', 'Total', '', fixed(data.managerScheduleTotal)],
        ]
      : [],
    empty: 'No additional manager schedule in this period',
    tones: [...data.managerScheduleRows.map(() => null), 'total'],
  })

  sections.push({
    key: 'payeOvertime',
    title: 'PAYE overtime',
    columns: ['Person', 'Job Number', 'Job', 'Overtime (hours × rate)'],
    rows: data.payeOvertimeRows.length
      ? [
          ...data.payeOvertimeRows.map((row) => [row.person, row.jobNumber, row.jobName, row.hoursCell ?? `${row.overtimeHours}h`]),
          ['', '', 'Total', `${data.payeOvertimeTotal}h`],
        ]
      : [],
    empty: 'No PAYE overtime in this period',
    tones: [...data.payeOvertimeRows.map(() => null), 'total'],
  })

  for (const [key, title, list, total] of [
    ['priceWork', 'Price Work', data.priceWorkRows, data.priceWorkTotal],
    ['expenses', 'Expenses', data.expenseRows, data.expenseTotal],
  ] as const) {
    sections.push({
      key,
      title,
      columns: ['Person', 'Title', 'Job Number', 'Date', 'Details', 'Amount'],
      rows: list.length
        ? [...list.map((row) => [row.person, row.title, row.jobNumber, row.date, row.details, money(row.amount)]), ['', '', '', '', `${title} Total`, money(total)]]
        : [],
      empty: `No ${title.toLowerCase()} in this period`,
      tones: [...list.map(() => null), 'total'],
    })
  }

  // Q1 / Q2: Person | Role | Dates | Line | Hours | Days | Rate | Pay, a total row, the invoice check line and a blank row.
  const payRows: string[][] = []
  const payTones: WeeklyReportSectionTone[] = []
  for (const person of data.paySummary) {
    for (const row of person.lines) {
      const money_ = row.source === 'claim'
      payRows.push([
        person.person,
        person.role,
        row.dates,
        row.line,
        money_ ? '' : hours(row.hours),
        // Rulebook 1.53.0 (A9): Days are rounded for display (`weeklyReportDaysText`); Pay is the exact hours priced.
        money_ ? '' : weeklyReportDaysText(row.daysExact ?? row.days, row.kind),
        row.rateText,
        row.payLabel ?? money(row.pay),
      ])
      payTones.push(null)
    }
    payRows.push([`${person.person} total`, '', '', '', '', '', '', person.personTotalLabel ?? money(person.personTotal)])
    payTones.push('total')
    if (person.check) {
      payRows.push(['', '', '', person.check.label, '', '', '', ''])
      payTones.push(person.check.tone === 'warn' ? 'warn' : person.check.tone === 'good' ? 'good' : null)
    }
    // Owner request (test week, 7 Dec): one blank row after each person's total and check line, so the total stands
    // out before the next person and before the Grand Total. Every renderer draws an all-blank row as a gap.
    payRows.push(WEEKLY_REPORT_PAY_COLUMNS.map(() => ''))
    payTones.push(null)
  }
  if (data.paySummary.length) {
    payRows.push(['', '', '', '', '', '', 'Grand Total', money(data.grandTotal)])
    payTones.push('total')
  }
  sections.push({
    key: 'paySummary',
    title: 'Pay Summary',
    columns: [...WEEKLY_REPORT_PAY_COLUMNS],
    rows: payRows,
    empty: 'No pay data for this period',
    weights: [1.2, 0.9, 0.8, 3.4, 0.6, 0.6, 1, 1],
    tones: payTones,
    note:
      [data.payHiddenPeople ? PAY_HIDDEN_NOTE : '', weeklyReportPaySummaryNote(data.paySummary.flatMap((person) => person.lines))]
        .filter(Boolean)
        .join(' ') || undefined,
  })
  return sections.map((section) => ({
    ...section,
    totalRows: section.rows.flatMap((_, index) => (section.tones?.[index] === 'total' ? [index] : [])),
  }))
}

/** "1 – 15 December 2026" (`paymentRunPeriodText`): a report period or payment run, organisation-zone day keys. */
export function weeklyReportPeriodText(input: { startDayKey: string; endDayKey: string }): string {
  return paymentRunPeriodText(input.startDayKey, input.endDayKey)
}

/** Rulebook 1.53.0 (B9): "16 Nov 2026 at 09:05" in the organisation zone, never the device's. */
export function weeklyReportGeneratedLabel(input: { atMs: number; timeZone: string }): string {
  const at = new Date(input.atMs)
  const zone = zoneOrLondon(input.timeZone)
  const { h, min } = partsInZone(at, zone)
  return `${englishInstantDayText(at, zone, 'dayShortMonthYear')} at ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

/** "WeeklyReport-20261116.pdf": the report's first day (organisation-zone day key). Owner decision 20 Dec, row 17 (c). */
export function weeklyReportFileName(input: { periodStartDayKey: string; extension: string }): string {
  return `WeeklyReport-${input.periodStartDayKey.replace(/-/g, '')}.${input.extension.replace(/^\./, '')}`
}

export const WEEKLY_REPORT_BRAND = 'PROJECT PLANNER'
export const WEEKLY_REPORT_TITLE = 'WEEKLY REPORT'
export const WEEKLY_REPORT_PERIOD_LABEL = 'Period'
export const WEEKLY_REPORT_INVOICING_PERIOD_LABEL = 'Invoicing period'
export const WEEKLY_REPORT_GENERATED_LABEL = 'Generated'

export type WeeklyReportSheetRow = { cells: string[]; bold: boolean }

/**
 * The rows of the one-sheet Excel file, in order: the header, then per section its title, columns, rows (or its empty
 * words), note and a blank row. Total rows are bold. A cell that starts a formula is the app's file writer to make safe.
 */
export function weeklyReportSheetRows(input: {
  organizationName: string
  periodText: string
  invoicingPeriodLabel: string
  generatedText: string
  sections: ReadonlyArray<Pick<WeeklyReportSection, 'title' | 'columns' | 'rows' | 'totalRows' | 'empty' | 'note'>>
}): WeeklyReportSheetRow[] {
  const plain = (cells: string[]): WeeklyReportSheetRow => ({ cells, bold: false })
  const rows = [
    plain([WEEKLY_REPORT_BRAND]),
    plain([input.organizationName]),
    plain([WEEKLY_REPORT_TITLE]),
    plain([WEEKLY_REPORT_PERIOD_LABEL, input.periodText]),
    plain([WEEKLY_REPORT_INVOICING_PERIOD_LABEL, input.invoicingPeriodLabel]),
    plain([WEEKLY_REPORT_GENERATED_LABEL, input.generatedText]),
    plain(['']),
  ]
  for (const section of input.sections) {
    rows.push(plain([section.title]), plain([...section.columns]))
    if (section.rows.length === 0) rows.push(plain([section.empty, ...section.columns.slice(1).map(() => '')]))
    else section.rows.forEach((cells, index) => rows.push({ cells, bold: section.totalRows.includes(index) }))
    if (section.note) rows.push(plain([section.note]))
    rows.push(plain(['']))
  }
  return rows
}

export const WEEKLY_REPORT_BUILD_FAILED_MESSAGE =
  'The report could not be worked out for this period. Nothing has been changed. Try another period, or reload the page.'
export const WEEKLY_REPORT_GENERATE_FAILED_MESSAGE =
  'The report could not be generated. Nothing has been changed. Check your connection and try again.'
export const WEEKLY_REPORT_PRINT_FAILED_MESSAGE = 'The report could not be printed. Try the PDF or Excel download instead.'
export const WEEKLY_REPORT_EXCEL_FAILED_MESSAGE = 'The Excel file could not be made. Check your connection and try again.'
export const WEEKLY_REPORT_PDF_FAILED_MESSAGE = 'The PDF could not be made. Check your connection and try again.'
export const WEEKLY_REPORT_CHOOSE_PERIOD_TEXT = 'Choose a period'

export type ReportPayStatus = 'loading' | 'ready' | 'failed'
export const REPORT_PAY_FAILED_MESSAGE = 'Could not load pay details, so this report cannot be built yet. Try again.'

export type ReportPayCheck = {
  status: ReportPayStatus
  loadingNames: string[]
  failedNames: string[]
  /** What the screen shows instead of the report (null when ready, or while the organisation itself loads). */
  message: string | null
}

/**
 * The weekly report and the Payrun Snapshot are built only when the pay (rate, employment type) of every person in them
 * is known: the organisation's pay status first, then each person's. Otherwise they are refused, naming who is still
 * loading or could not be read; never priced from a record whose pay was not read. `people` are only those the report
 * prices or lists (`weeklyReportPricedPeople`; the figures' `pricedUserIds` and `pricedCatalogueOperativeIds`).
 */
export function reportPayCheck(input: {
  organizationStatus: ReportPayStatus
  people: ReadonlyArray<{ name: string; status: ReportPayStatus }>
}): ReportPayCheck {
  if (input.organizationStatus === 'failed') {
    return { status: 'failed', loadingNames: [], failedNames: [], message: REPORT_PAY_FAILED_MESSAGE }
  }
  if (input.organizationStatus === 'loading') return { status: 'loading', loadingNames: [], failedNames: [], message: null }
  const loadingNames = input.people.filter((person) => person.status === 'loading').map((person) => person.name)
  const failedNames = input.people.filter((person) => person.status === 'failed').map((person) => person.name)
  if (failedNames.length > 0) {
    return {
      status: 'failed',
      loadingNames,
      failedNames,
      message: `Could not load pay details for ${failedNames.join(', ')}, so this report cannot be built yet. Try again.`,
    }
  }
  if (loadingNames.length > 0) {
    return { status: 'loading', loadingNames, failedNames, message: `Waiting for pay details for ${loadingNames.join(', ')}…` }
  }
  return { status: 'ready', loadingNames, failedNames, message: null }
}

export type ReportReadsCheck = {
  /** False: the report is not built; the app shows `message` with Retry, which reads everything again. */
  ready: boolean
  failedNames: string[]
  message: string | null
}

/**
 * The Weekly report and the Payrun Snapshot are built only from complete reads (owner, 23 Dec): when anyone's
 * timesheets or pay details, the bookings, jobs or annual leave, the company settings, the operatives list, the sub
 * contractor names, the bank holidays, the pay-rate history, the approved clashes or the Snapshot's own records could not
 * be loaded, nothing is shown but why, naming the people. The app says a read failed only when it did: a person with no
 * timesheet, a company with no operatives, sub contractors, leave, history or clashes, or a country with no bank holiday
 * list (`bankHolidayServiceAnswer`), is a complete read of nothing. Each report passes only the lists it is made from.
 */
export function reportReadsCheck(input: {
  /** The bookings (manager and sub contractor ones too) or the jobs did not load from the server. Named first. */
  bookingsFailed?: boolean | null
  /**
   * 1.186.0: the company's settings (its payment runs, working hours, payday and country) did not load. Remembered or
   * default settings never stand in: the hours and pay would be another company's rules.
   */
  settingsFailed?: boolean | null
  /** 1.186.0: the operatives list (`organizations/{orgId}/operatives`), which names people and joins their ids. */
  operativesFailed?: boolean | null
  /** 1.186.0: the sub contractors (`organizations/{orgId}/subcontractors`), whose names the bookings do not hold. */
  subcontractorsFailed?: boolean | null
  leaveFailed?: boolean | null
  /** The bank holidays of the company's region, or which region it is. */
  bankHolidaysFailed?: boolean | null
  /** People of the company, with something in the period, whose own record could not be read. */
  payFailedNames?: ReadonlyArray<string> | null
  /** The people one or more of whose timesheet reads failed. */
  timesheetsFailedNames?: ReadonlyArray<string> | null
  payRateHistoryFailed?: boolean | null
  clashApprovalsFailed?: boolean | null
  /** Payrun Snapshot: overtime requests, reviews and reports, claim reports, price work or expenses. */
  payrunRecordsFailed?: boolean | null
}): ReportReadsCheck {
  const names = (list: ReadonlyArray<string> | null | undefined) => [...new Set((list ?? []).map((name) => String(name ?? '').trim() || 'Unknown'))]
  const payFailedNames = names(input.payFailedNames)
  const timesheetsFailedNames = names(input.timesheetsFailedNames)
  const failedNames = [...new Set([...payFailedNames, ...timesheetsFailedNames])]
  const missing = [
    ...(input.bookingsFailed ? ['bookings and jobs'] : []),
    ...(input.settingsFailed ? ['company settings'] : []),
    ...(input.operativesFailed ? ['the operatives list'] : []),
    ...(input.subcontractorsFailed ? ['sub contractor names'] : []),
    ...(input.leaveFailed ? ['annual leave'] : []),
    ...(input.bankHolidaysFailed ? ['bank holidays'] : []),
    ...(input.payRateHistoryFailed ? ['pay-rate history'] : []),
    ...(input.clashApprovalsFailed ? ['approved clashes'] : []),
    ...(input.payrunRecordsFailed ? ['overtime, price work and expense records'] : []),
    ...(payFailedNames.length > 0 ? [`pay details for ${payFailedNames.join(', ')}`] : []),
    ...(timesheetsFailedNames.length > 0 ? [`timesheets for ${timesheetsFailedNames.join(', ')}`] : []),
  ]
  if (missing.length === 0) return { ready: true, failedNames, message: null }
  const last = missing[missing.length - 1]
  const list = missing.length === 1 ? last : `${missing.slice(0, -1).join(', ')} and ${last}`
  return { ready: false, failedNames, message: `Could not load ${list}, so this report cannot be built yet. Try again.` }
}

export type WeeklyReportGenerateReason = 'access' | 'period' | 'pay' | 'bankHolidays' | 'build' | 'peoplePay'

/**
 * Whether Generate Report may run, checked in this order: the viewer may open the report (`canOpenWeeklyReport`); a
 * period is chosen; the organisation's pay is read; the region's bank holidays are loaded; the figures could be worked
 * out; everyone they price has their pay read. `message` is null where the app only waits (or shows no page at all).
 */
export function weeklyReportGenerateCheck(input: {
  viewer: unknown
  periodChosen: boolean
  organizationPayStatus: ReportPayStatus
  bankHolidaysLoaded: boolean
  /** True when building the figures or sections threw. */
  buildFailed: boolean
  people: ReadonlyArray<{ name: string; status: ReportPayStatus }>
}): { ready: boolean; reason: WeeklyReportGenerateReason | null; message: string | null } {
  const stop = (reason: WeeklyReportGenerateReason, message: string | null) => ({ ready: false, reason, message })
  if (!canOpenWeeklyReport(input.viewer)) return stop('access', null)
  if (!input.periodChosen) return stop('period', WEEKLY_REPORT_CHOOSE_PERIOD_TEXT)
  if (input.organizationPayStatus !== 'ready') {
    return stop('pay', reportPayCheck({ organizationStatus: input.organizationPayStatus, people: [] }).message)
  }
  if (!input.bankHolidaysLoaded) return stop('bankHolidays', null)
  if (input.buildFailed) return stop('build', WEEKLY_REPORT_BUILD_FAILED_MESSAGE)
  const pay = reportPayCheck({ organizationStatus: 'ready', people: input.people })
  if (pay.status !== 'ready') return stop('peoplePay', pay.message)
  return { ready: true, reason: null, message: null }
}
