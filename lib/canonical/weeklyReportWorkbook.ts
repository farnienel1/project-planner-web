/**
 * Rulebook §7 (owner, 30 Dec): the Weekly report's Excel file. One sheet: each project with its total, the other work,
 * and at the bottom each person with their own section and total; a blank row after every section; totals bold. The
 * warnings stand on a second sheet. The figures are `weeklyReportFigures` and the words those of `weeklyReportSections`;
 * this file says which cell each stands in, so every app draws the same file. Hours always stand in one column, days in
 * the next and money in the last, as numbers Excel can add up.
 */

import { formatMoney } from './money'
import { PAY_HIDDEN_NOTE } from './reportPay'
import { weeklyReportDaysText, weeklyReportPaySummaryNote } from './weeklyReportPay'
import {
  NO_PROJECT_HOURS_TEXT,
  WEEKLY_REPORT_GENERATED_LABEL,
  WEEKLY_REPORT_INVOICING_PERIOD_LABEL,
  WEEKLY_REPORT_PERIOD_LABEL,
  WEEKLY_REPORT_TITLE,
  type WeeklyReportSectionFigures,
} from './weeklyReportSections'

export type WeeklyReportWorkbookFormat = 'money' | 'hours' | 'days'
/** Text, a number, or text with a `tone` (`right`: with the numbers; `good`, `warn`: a timesheet line that agrees with the report or not) or too long for its row (`wrap`). */
export type WeeklyReportWorkbookCell = string | { value: number; format: WeeklyReportWorkbookFormat } | { text: string; tone?: 'right' | 'good' | 'warn'; wrap?: true }
/** How a row is drawn. `heading`: a table's title; `columns`: its column names; `check`: what the person's timesheet says, in its first cell, its `tone` over the whole row. Text runs on over empty cells beside it. */
export type WeeklyReportWorkbookRowStyle = 'brand' | 'title' | 'meta' | 'heading' | 'columns' | 'row' | 'total' | 'check' | 'grandTotal' | 'empty' | 'note' | 'blank'
export type WeeklyReportWorkbookRow = { style: WeeklyReportWorkbookRowStyle; cells: WeeklyReportWorkbookCell[] }
export type WeeklyReportWorkbookSheet = {
  name: string
  /** Column widths in characters. */
  widths: number[]
  rows: WeeklyReportWorkbookRow[]
}

type Row = WeeklyReportWorkbookRow
type Cell = WeeklyReportWorkbookCell

/** A number as the screen and the PDF print it; an empty cell when an app gave none, never a wrong 0 or a damaged file. */
const figure = (format: WeeklyReportWorkbookFormat, value: number, printed: (value: number) => number): Cell =>
  Number.isFinite(value) ? { value: printed(value), format } : ''
const twoDecimals = (value: number) => Number(value.toFixed(2))
const moneyCell = (value: number) => figure('money', value, twoDecimals)
const hoursCell = (value: number) => figure('hours', value, (exact) => Math.round(exact * 100) / 100)
const daysCell = (value: number) => figure('days', value, twoDecimals)
const right = (text: string): Cell => ({ text, tone: 'right' })
const rowOf = (style: WeeklyReportWorkbookRowStyle, ...cells: Cell[]): Row => ({ style, cells })
const BLANK: Row = { style: 'blank', cells: [] }

/** A table: its title, column names, rows and total, or its empty words; then a blank row. */
function table(input: { title: string; columns: string[]; rows: Row[]; total?: Row; empty: string }): Row[] {
  if (input.rows.length === 0) return [rowOf('heading', input.title), rowOf('empty', input.empty), BLANK]
  return [rowOf('heading', input.title), rowOf('columns', ...input.columns), ...input.rows, ...(input.total ? [input.total] : []), BLANK]
}

/** A line longer than its own cell and the empty ones beside it wraps in its cell, so no text is ever cut. */
function fitted(sheet: WeeklyReportWorkbookSheet): WeeklyReportWorkbookSheet {
  const fit = (cells: Cell[]) =>
    cells.map((cell, at) => {
      if (typeof cell !== 'string') return cell
      let room = sheet.widths[at]
      for (let next = at + 1; cells[next] === ''; next += 1) room += sheet.widths[next]
      return cell.length > room ? { text: cell, wrap: true as const } : cell
    })
  return { ...sheet, rows: sheet.rows.map((line) => (line.style === 'row' ? { ...line, cells: fit(line.cells) } : line)) }
}

/** Excel's number format of a money cell in the company's currency: "£1,234.50". */
export function weeklyReportWorkbookMoneyFormat(currencyCode: string): string {
  const symbol = formatMoney(0, currencyCode).replace(/0\.00$/, '')
  return `"${symbol.replace(/"/g, '')}"#,##0.00`
}

/** The sheets of the Weekly report's Excel file, in order. */
export function weeklyReportWorkbookSheets(input: {
  figures: WeeklyReportSectionFigures
  periodText: string
  generatedText: string
}): WeeklyReportWorkbookSheet[] {
  const { figures } = input
  const header = [
    rowOf('brand', figures.organizationName),
    rowOf('title', WEEKLY_REPORT_TITLE),
    rowOf('meta', WEEKLY_REPORT_PERIOD_LABEL, input.periodText),
    rowOf('meta', WEEKLY_REPORT_INVOICING_PERIOD_LABEL, figures.invoicingPeriodLabel),
    rowOf('meta', WEEKLY_REPORT_GENERATED_LABEL, input.generatedText),
  ]
  const warnings = figures.warnings.length
  const unread = figures.unreadNotice ? [rowOf('note', figures.unreadNotice)] : []

  // Columns A to I on every table: hours in F, days in G, money in I.
  const projects = figures.projectGroups.length
    ? figures.projectGroups.flatMap((group) =>
        table({
          title: `Project Breakdown — ${group.projectName}`,
          columns: ['Project', 'Job No.', 'Person', 'Trade', 'Role', 'Hours', 'Paid days', '', ''],
          rows: group.rows.map((line) => rowOf('row', group.projectName, group.jobNumber, line.person, line.trade, line.role, hoursCell(line.hours), daysCell(line.days), '', '')),
          total: rowOf('total', 'Project Total', '', '', '', '', hoursCell(group.projectHours), daysCell(group.projectTotal), '', ''),
          empty: NO_PROJECT_HOURS_TEXT,
        })
      )
    : table({ title: 'Project Breakdown', columns: [], rows: [], empty: NO_PROJECT_HOURS_TEXT })
  const allProjects = [
    rowOf('grandTotal', 'All Project Work', '', '', '', '', hoursCell(figures.allProjectHoursTotal ?? 0), daysCell(figures.allProjectWorkTotal), '', ''),
    BLANK,
  ]

  const otherWork = [
    ...table({
      title: 'Sub Contractors',
      columns: ['Project', 'Job No.', 'Sub Contractor', 'People', 'Type', 'Time', 'Days', '', ''],
      rows: figures.subContractorRows.map((line) => rowOf('row', line.projectName, line.jobNumber, line.subContractor, line.people || '—', line.type, line.time, daysCell(line.days), '', '')),
      total: rowOf('total', 'Sub Contractor total', '', '', '', '', '', daysCell(figures.subContractorTotal), '', ''),
      empty: 'No sub contractor bookings in this period',
    }),
    ...table({
      title: 'Annual Leave',
      columns: ['Person', 'Role', 'Type', '', '', '', 'Days', '', ''],
      rows: figures.annualLeaveRows.map((line) => rowOf('row', line.person, line.role, line.type, '', '', '', daysCell(line.days), '', '')),
      total: rowOf('total', 'Annual Leave Total', '', '', '', '', '', daysCell(figures.annualLeaveTotal), '', ''),
      empty: 'No annual leave in this period',
    }),
    ...table({
      title: 'Manager / Admin Additional Schedule',
      columns: ['Person', 'Role', 'Location', 'Time', '', 'Hours', 'Paid days', '', ''],
      rows: figures.managerScheduleRows.map((line) => rowOf('row', line.person, line.role, line.location, line.time, '', hoursCell(line.hours), daysCell(line.days), '', '')),
      total: rowOf('total', 'Total', '', '', '', '', hoursCell(figures.managerScheduleRows.reduce((all, line) => all + line.hours, 0)), daysCell(figures.managerScheduleTotal), '', ''),
      empty: 'No additional manager schedule in this period',
    }),
    ...table({
      title: 'PAYE overtime',
      columns: ['Person', 'Job Number', 'Job', 'Overtime (hours × rate)', '', 'Hours', '', '', ''],
      rows: figures.payeOvertimeRows.map((line) => rowOf('row', line.person, line.jobNumber, line.jobName, line.hoursCell ?? `${line.overtimeHours}h`, '', hoursCell(line.overtimeHours), '', '', '')),
      total: rowOf('total', 'Total', '', '', '', '', hoursCell(figures.payeOvertimeTotal), '', '', ''),
      empty: 'No PAYE overtime in this period',
    }),
    ...(
      [
        ['Price Work', figures.priceWorkRows, figures.priceWorkTotal],
        ['Expenses', figures.expenseRows, figures.expenseTotal],
      ] as const
    ).flatMap(([title, list, sum]) =>
      table({
        title,
        columns: ['Person', 'Job Number', 'Title', 'Details', 'Date', '', '', '', 'Amount'],
        rows: list.map((line) => rowOf('row', line.person, line.jobNumber, line.title, line.details, line.date, '', '', '', moneyCell(line.amount))),
        total: rowOf('total', `${title} Total`, '', '', '', '', '', '', '', moneyCell(sum)),
        empty: `No ${title.toLowerCase()} in this period`,
      })
    ),
  ]

  const checkRow = ({ check }: (typeof figures.paySummary)[number]): Row[] =>
    check ? [rowOf('check', check.tone === 'neutral' ? check.label : { text: check.label, tone: check.tone }, '', '', '', '', '', '', '', '')] : []
  const labour = figures.paySummary.map((person) => person.lines.filter((line) => line.source !== 'claim'))
  const totals = (lines: (typeof labour)[number]): Cell[] => [
    hoursCell(lines.reduce((all, line) => all + line.hours, 0)),
    daysCell(lines.reduce((all, line) => all + (line.daysExact ?? line.days), 0)),
  ]
  const people = figures.paySummary.flatMap((person, at) => [
    rowOf('heading', `Pay Summary — ${person.person}`),
    rowOf('columns', 'Person', 'Role', 'Dates', 'Line', '', 'Hours', 'Days', 'Rate', 'Pay'),
    ...person.lines.map((line) => {
      const claim = line.source === 'claim'
      return rowOf(
        'row', person.person, person.role, line.dates, line.line, '',
        claim ? '' : hoursCell(line.hours), claim ? '' : daysCell(Number(weeklyReportDaysText(line.daysExact ?? line.days, line.kind))), right(line.rateText), line.payLabel ? right(line.payLabel) : moneyCell(line.pay)
      )
    }),
    rowOf('total', `${person.person} total`, '', '', '', '', ...totals(labour[at]), '', person.personTotalLabel ? right(person.personTotalLabel) : moneyCell(person.personTotal)),
    ...checkRow(person),
    BLANK,
  ])
  // As the money beside them and `PAY_HIDDEN_NOTE`: only the people whose pay the viewer may see.
  const paid = labour.filter((_, at) => !figures.paySummary[at].personTotalLabel).flat()
  const pay = people.length
    ? [
        ...people,
        rowOf('grandTotal', 'Grand Total', '', '', '', '', ...totals(paid), '', moneyCell(figures.grandTotal)),
      ]
    : [rowOf('heading', 'Pay Summary'), rowOf('empty', 'No pay data for this period')]
  const payNotes = [
    figures.payHiddenPeople ? PAY_HIDDEN_NOTE : '',
    weeklyReportPaySummaryNote(figures.paySummary.flatMap((person) => person.lines)),
  ].filter(Boolean)

  const sheets: WeeklyReportWorkbookSheet[] = [
    {
      name: 'Weekly Report',
      widths: [32, 15, 28, 40, 24, 13, 11, 16, 20],
      rows: [
        ...header,
        ...(warnings ? [rowOf('meta', 'Warnings', `${warnings}, listed on the sheet "Warnings"`)] : []),
        ...unread,
        BLANK,
        ...projects,
        ...allProjects,
        ...otherWork,
        ...pay,
        ...payNotes.map((text) => rowOf('note', text)),
      ],
    },
    {
      name: 'Warnings',
      widths: [18, 12, 24, 15, 28, 72, 28],
      rows: [
        ...header,
        BLANK,
        ...table({
          title: 'Warnings Summary',
          columns: ['Status', 'Priority', 'Type', 'Date', 'Description', 'Detail', 'For'],
          rows: figures.warnings.map((line) => rowOf('row', line.status, line.priority, line.type, line.date, line.description, line.detail, line.forPerson)),
          empty: 'No warnings in period',
        }),
        ...unread,
        ...(unread.length ? [BLANK] : []),
        ...table({
          title: 'Approved clashes',
          columns: ['', 'Priority', 'Type', 'Date', 'Person', 'Detail', ''],
          rows: (figures.approvedClashes ?? []).map((line) => rowOf('row', '', line.priority, line.type, line.date, line.person, line.detail, '')),
          empty: 'No clashes approved in this period',
        }),
      ],
    },
  ]
  return sheets.map(fitted)
}
