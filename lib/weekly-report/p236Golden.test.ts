/**
 * P236 (rulebook 1.143.0): golden tests of web's weekly report. `p236Golden.json` was recorded from web's code BEFORE
 * the report moved into `lib/canonical` (`weeklyReportData`, `weeklyReportSections`) and must never change because of
 * the move: the report data, every section (the screen, PDF, HTML and Excel draw these), the Excel rows, and the whole
 * HTML, SpreadsheetML, .xlsx and PDF (sha256). Regenerate only for a deliberate behaviour change:
 * `P236_GOLDEN_WRITE=1 npx tsx --test lib/weekly-report/p236Golden.test.ts`.
 */
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { organizationTimeZone } from '../canonical/index.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import { formatReportPeriodLabel, resolveCustomPeriod, resolveWeekPeriod } from './invoicingPeriodUtils.ts'
import * as f from './p236Golden.fixtures.ts'
import { buildWeeklyReportData, weeklyReportLeavePeople, type WeeklyReportData } from './weeklyReportData.ts'
import { buildWeeklyReportHtml, buildWeeklyReportSpreadsheetXml, buildWeeklyReportXlsx, weeklyReportSheetRows } from './weeklyReportGenerator.ts'
import { buildWeeklyReportPdf } from './weeklyReportPdf.ts'
import { weeklyReportGeneratedLabel, weeklyReportSections } from './weeklyReportSections.ts'

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-05T23:07:09.125Z') })
/** The Warnings key of one unbooked row in the fixtures. */
const UNBOOKED_KEY = 'unbooked-2026-09-16-norate'
const GOLDEN = new URL('./p236Golden.json', import.meta.url)
const WRITE = process.env.P236_GOLDEN_WRITE === '1'
const golden: Record<string, unknown> = WRITE ? {} : JSON.parse(readFileSync(GOLDEN, 'utf8'))
const recorded: Record<string, unknown> = {}
const checked = new Set<string>()
after(() => {
  if (WRITE) writeFileSync(GOLDEN, `{\n${Object.entries(recorded).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')}\n}\n`)
})
function keep(name: string, value: unknown) {
  const held = JSON.parse(JSON.stringify(value ?? null)) as unknown
  checked.add(name)
  if (WRITE) recorded[name] = held
  else assert.deepEqual(held, golden[name], name)
}
const sha = (value: string | Uint8Array | ArrayBuffer) => createHash('sha256').update(typeof value === 'string' ? value : new Uint8Array(value as ArrayBuffer)).digest('hex')

/** JSON with sorted keys, so the order fields are written in never matters. */
const stable = (value: unknown): string =>
  JSON.stringify(JSON.parse(JSON.stringify(value)), (_key, held) =>
    held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1))) : held
  )

type Input = Parameters<typeof buildWeeklyReportData>[0]
function input(country: string, partial: Partial<Input> = {}): Input {
  return {
    organizationName: 'Raccord & Sons (UK)', companyLogoURL: 'https://x/logo.png', period: { ...f.PERIOD, label: 'x' },
    bookings: f.bookings, managerSiteBookings: f.managerSiteBookings, subcontractorBookings: f.subcontractorBookings, subcontractors: f.subcontractors,
    operatives: f.operatives, users: f.users, projects: f.allProjects, smallWorks: f.smallWorks, holidays: f.holidays, orgDetails: f.orgDetails(country),
    history: f.history, userIdAliases: f.userIdAliases, bankHolidayDayKeys: f.bankHolidayDayKeys, formerPeople: f.formerPeople, viewer: f.admin as never,
    ...partial,
  }
}
async function record(name: string, data: WeeklyReportData) {
  // The whole report data of one scenario in full; the others as a hash (their sections are kept in full below).
  const full = name === 'GB signed'
  keep(`${name}: data`, full ? data : sha(stable(data)))
  keep(`${name}: sections`, weeklyReportSections(data))
  const excel = weeklyReportSheetRows(data).map((row) => (row.bold ? ['*', ...row.cells] : row.cells))
  keep(`${name}: excel rows`, full ? excel : sha(JSON.stringify(excel)))
  keep(`${name}: files`, { html: sha(buildWeeklyReportHtml(data)), spreadsheetXml: sha(buildWeeklyReportSpreadsheetXml(data)), xlsx: sha(await buildWeeklyReportXlsx(data)), pdf: sha(await buildWeeklyReportPdf(data)) })
}
function inZone<T>(country: string, run: () => T): T {
  setActiveOrganizationTimeZone(organizationTimeZone(country))
  return run()
}

for (const country of ['GB', 'US', 'NZ']) {
  const zone = organizationTimeZone(country)
  for (const name of Object.keys(f.sheetScenarios(zone))) {
    if (country !== 'GB' && name !== 'signed' && name !== 'live') continue
    test(`${country} ${name}`, async () => {
      setActiveOrganizationTimeZone(zone)
      await record(`${country} ${name}`, buildWeeklyReportData(input(country, f.feedFor(f.sheetScenarios(zone)[name], zone))))
    })
  }
}

test('viewers: pay hidden, operatives manager, nobody, every figure', async () => {
  const feed = inZone('GB', () => f.feedFor(f.sheetScenarios('Europe/London').signed, 'Europe/London'))
  await record('viewer line manager', buildWeeklyReportData(input('GB', { ...feed, viewer: f.users[2] as never })))
  await record('viewer operatives manager', buildWeeklyReportData(input('GB', { ...feed, viewer: f.operativesManager as never })))
  await record('viewer none', buildWeeklyReportData(input('GB', { ...feed, viewer: null })))
  await record('viewer show all', buildWeeklyReportData(input('GB', { ...feed, viewer: null, showAllPay: true })))
})

test('a booking changed after signing: the live figures come back', async () => {
  inZone('GB', () => undefined)
  const changed = f.bookings.map((row) => (row.id === 'b-full' ? { ...row, timeSlot: 'CUSTOM_HOURS' as const, workStartTime: '08:00', workEndTime: '12:00', updatedAt: new Date('2026-10-03T09:00:00Z') } : row))
  const feed = f.feedFor(f.sheetScenarios('Europe/London').signed, 'Europe/London', changed)
  await record('changed since signed', buildWeeklyReportData(input('GB', { ...feed, bookings: changed })))
})

test('clash decisions: approved, dismissed, half approved', async () => {
  inZone('GB', () => undefined)
  const open = buildWeeklyReportData(input('GB'))
  await record('clashes undecided', open)
  const pairs = [['b-overlap1', 'b-overlap2'], ['pat-1', 'pat-2'], ['h-1', 'h-2']]
  const accepted = (rows: string[][]) => rows.map(([bookingAId, bookingBId]) => ({ bookingAId, bookingBId })) as never
  const seen = buildWeeklyReportData(input('GB', { warningDecisions: { resolvedKeys: [], approvedKeys: [], acceptedClashes: accepted(pairs) } }))
  await record('clashes approved', seen)
  assert.ok(seen.approvedClashes.length >= 3)
  const keys = seen.approvedClashes.map((row) => row.resolutionKey)
  // Dismissing clashes and one unbooked row takes them off the open warnings; none becomes an approved clash.
  const dismissed = buildWeeklyReportData(input('GB', { warningDecisions: { resolvedKeys: [...keys, UNBOOKED_KEY], approvedKeys: [], acceptedClashes: [] } }))
  assert.equal(dismissed.warnings.length, open.warnings.length - keys.length - 1)
  await record('clashes dismissed', dismissed)
  await record('clashes one approved', buildWeeklyReportData(input('GB', { warningDecisions: { resolvedKeys: [], approvedKeys: keys.slice(0, 1), acceptedClashes: accepted([['PAT-2', 'pat-1']]) } })))
})

test('settings: weekends covered, clashes off, no organisation document, another currency', async () => {
  inZone('GB', () => undefined)
  const base = f.orgDetails('GB')
  await record('weekends', buildWeeklyReportData(input('GB', { orgDetails: { ...base, warningDetection: { ...base.warningDetection, includeWeekendsForUnbookedLabour: true, weekendCoverage: { saturday: { enabled: true, start: '08:00', end: '13:00' }, sunday: { enabled: false, start: null, end: null } } } } })))
  await record('clashes off euro', buildWeeklyReportData(input('GB', { orgDetails: { ...base, currencyCode: 'EUR', currency: 'EUR', warningDetection: { ...base.warningDetection, detectClashes: false } } })))
  await record('loose policy', buildWeeklyReportData(input('GB', { orgDetails: { ...base, payrollTimePolicyState: undefined, currencyCode: 'PLN' } as never })))
  await record('recurring run', buildWeeklyReportData(input('GB', { orgDetails: { ...base, invoicing: { ...base.invoicing, paymentRunMode: 'recurring_timeframe' } } })))
  await record('no organisation document', buildWeeklyReportData(input('GB', { orgDetails: null })))
  await record('empty', buildWeeklyReportData(input('GB', { bookings: [], managerSiteBookings: [], subcontractorBookings: [], holidays: [], users: [], operatives: [] })))
})

test('labels', () => {
  for (const country of ['GB', 'US', 'NZ']) {
    const zone = organizationTimeZone(country)
    setActiveOrganizationTimeZone(zone)
    const at = ['2026-01-01T00:00:00Z', '2026-03-29T01:30:00Z', '2026-09-30T23:59:00Z', '2026-10-25T01:15:00Z', '2027-02-28T12:05:00Z']
    keep(`labels ${country}`, {
      generated: at.map((iso) => weeklyReportGeneratedLabel({ generatedAt: new Date(iso), timeZone: zone })),
      period: at.map((iso, index) => formatReportPeriodLabel(new Date(iso), new Date(at[Math.min(index + 1, at.length - 1)]))),
      week: resolveWeekPeriod('2026-09-17'),
      custom: resolveCustomPeriod('2026-12-28', '2027-01-03'),
    })
  }
  setActiveOrganizationTimeZone('Europe/London')
  keep('leave people', weeklyReportLeavePeople(f.users, f.operatives, f.userIdAliases))
})

test('every recorded golden is still checked', () => {
  assert.deepEqual([...checked].sort(), Object.keys(WRITE ? recorded : golden).sort())
})
