/**
 * Contract fixtures for the rules Android's last pages waited for (P350, P751, P774, P788): the month strip and two lines of
 * the Payment runs settings, the search on the first page of "Book yourself in", the ready-made qualification library, and
 * the search and the filter sheets of the people lists.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { paymentRunMonthCoverage } from './organizationSettings'
import { peopleFilter, peopleFilterLine, peopleSearch, type PeopleFilterField } from './peopleSearch'
import { payePaydayPendingChange, payePaydayShortMonthNote } from './payePayrun'
import { enabledScheduleLocations, selfBookingPlaceSearch } from './scheduleOptions'
import { STARTER_QUALIFICATION_LIBRARY, starterQualificationWrites } from './starterQualificationLibrary'

const runs = (...days: Array<[number, number]>) => ({
  paymentRunMode: 'date_ranges' as const,
  paymentRunDateRanges: days.map(([startDay, endDay]) => ({ startDay, endDay })),
})
export const MONTH_STRIPS = {
  'every day once': runs([1, 15], [16, 31]),
  'the 15th in no run': runs([1, 14], [16, 31]),
  'the 16th in both runs': runs([1, 16], [16, 31]),
  'days missing and days twice': runs([1, 10], [9, 20]),
  'the runs the other way round': runs([16, 31], [1, 15]),
  'run 1 with no days set': runs([0, 0], [16, 31]),
  'run 1 with no start day': runs([0, 15], [16, 31]),
  'run 2 with its end before its start': runs([1, 15], [31, 16]),
  'one run only': runs([1, 15]),
  'weekly runs': { ...runs([1, 15], [16, 31]), paymentRunMode: 'recurring_timeframe' as const },
}

export const PAYDAY_TODAY = '2026-11-25'
const payday = (...rows: Array<[number, string]>) => ({ invoicing: { payePayday: rows[rows.length - 1]?.[0], payePaydayHistory: rows.map(([day, effectiveFrom]) => ({ day, effectiveFrom })) } })
export const PAYDAY_ORGANISATIONS = {
  'no payday': { invoicing: {} },
  'a payday saved without history': { invoicing: { payePayday: 25 } },
  'no change waiting': payday([16, '2026-10-26']),
  'a change from tomorrow': payday([16, '2026-10-26'], [25, '2026-11-26']),
  'a change from today': payday([16, '2026-10-26'], [25, '2026-11-25']),
  'two changes waiting': payday([16, '2026-10-26'], [25, '2026-11-26'], [31, '2026-12-26']),
}
export const PAYDAYS_SHOWN: ReadonlyArray<number | null> = [null, 1, 28, 29, 30, 31]

const job = (id: string, jobNumber: string, siteName: string, clientName: string) => ({ id, jobNumber, siteName, client: { name: clientName } })
export const BOOK_YOURSELF_PAGE = {
  locations: enabledScheduleLocations({ showWorkingFromHome: false, customItems: ['High Street depot', 'Café store', 'Van'], customItemEnabled: { Van: false } }),
  ownProjects: [job('p1', 'J-1', 'High Street', 'Northgate'), job('p2', 'J-2', 'Mill Lane', 'Northgate')],
  ownSmallWorks: [job('s1', 'SW-7', 'Café refit', 'Harbour')],
  projects: [job('p1', 'J-1', 'High Street', 'Northgate'), job('p2', 'J-2', 'Mill Lane', 'Northgate'), job('p3', 'J-3', 'Upper High Street', 'Harbour')],
  smallWorks: [job('s1', 'SW-7', 'Café refit', 'Harbour'), job('s2', 'SW-8', 'Office fit-out', 'Northgate')],
}
export const BOOK_YOURSELF_TYPED: ReadonlyArray<string | null> = [
  null, '', '   ', 'HIGH STREET', '  high str ', 'street high', 'j-1 high', 'café', 'cafe', 'office', 'home', 'van', 'northgate', 'custom location', 'nothing like it',
]

const codes = STARTER_QUALIFICATION_LIBRARY.map((row) => row.code)
export const LIBRARY_HELD = {
  'all but the first, one that lasts half a year and the last': codes.filter((code) => !['EL-ECS-IE', 'CSCS-RED-PROV', 'PRO-IOSH'].includes(code)),
  'every row, and one the company added': [...codes, '3F2504E0-4F89-41D3-9A0C-0305E82C3301'],
}

const person = (id: string, firstName: string, surname: string, email: string, more: Record<string, unknown> = {}) => ({ id, firstName, surname, email, ...more })
/** Made-up people. */
export const PEOPLE = [
  person('ann', 'Ann', 'Smith', 'ann@site.example', { mobileNumber: '07700 900123', startDateText: '12 Jan 2026', dayRate: 150.25, qualificationNames: ['ECS Gold Card', 'First Aid'] }),
  person('joann', 'Jo', 'Annand', 'jo@site.example', { startDateText: '3 Feb 2025', hourlyRate: 22.5 }),
  person('dan', 'Dan', 'Hann', 'annex@site.example', { startDateText: '1 Dec 2024', dayRate: 1500, hourlyRate: 22 }),
  person('zoe', 'Zoë', 'Élan', 'zoe@site.example', { mobileNumber: '+44 7700 900456', dayRate: 0 }),
  person('weiss', 'Jörg', 'Weiß', 'jw@site.example', { hourlyRate: 23.5, qualificationNames: [] }),
  person('ipek', 'İpek', 'Kaya', 'kaya@site.example'),
  person('smith', 'Smith', 'Ann-Marie', 'sam@site.example', { mobileNumber: '' }),
  person('invited', '', '', 'anna@site.example'),
]
export const PEOPLE_TYPED: ReadonlyArray<string | null> = [
  null, '', '  ', 'ann', ' ANN ', 'smith ann', 'ann smith', 'zoë', 'zoe', 'ÉLAN', 'weiß', 'weiss', 'i', 'ipek', 'İpek', '900123', '07700 900', '7700900123', 'site.example', 'nobody',
]
export const PEOPLE_FILTERED: ReadonlyArray<[PeopleFilterField, string | null, boolean?]> = [
  ['firstName', null], ['firstName', ''], ['firstName', ' '], ['firstName', 'AN'], ['firstName', 'zoe'], ['firstName', 'i'], ['surname', 'élan'], ['surname', 'WEISS'], ['surname', 'ann'], ['email', 'annex'], ['mobileNumber', '7700'],
  ['startDate', 'jan 2026'], ['startDate', '1'], ['startDate', 'jan 2026', true], ['qualifications', 'gold'], ['qualifications', 'gold', true],
  ['dayRate', '150'], ['dayRate', '22'], ['dayRate', '22.5'], ['dayRate', '24'], ['dayRate', '0'], ['dayRate', '150', true], ['email', 'annex', true],
]

export function androidWaitingScreenCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, settings] of Object.entries(MONTH_STRIPS)) push('paymentRunMonthCoverage', name, [settings], paymentRunMonthCoverage as never)
  for (const [name, organization] of Object.entries(PAYDAY_ORGANISATIONS)) push('payePaydayPendingChange', name, [organization, PAYDAY_TODAY], payePaydayPendingChange as never)
  for (const day of PAYDAYS_SHOWN) push('payePaydayShortMonthNote', `payday ${day ?? 'not set'}`, [day], payePaydayShortMonthNote as never)
  for (const query of BOOK_YOURSELF_TYPED) push('selfBookingPlaceSearch', `typed ${JSON.stringify(query)}`, [{ ...BOOK_YOURSELF_PAGE, query }], selfBookingPlaceSearch as never)
  push('selfBookingPlaceSearch', 'somebody with no jobs, who may book jobs only', [{ projects: [], smallWorks: [], ownProjects: [], ownSmallWorks: [], locations: [], query: '' }], selfBookingPlaceSearch as never)
  for (const [name, existingDocumentIds] of Object.entries(LIBRARY_HELD)) push('starterQualificationWrites', name, [{ existingDocumentIds, nowMs: 1_798_000_000_000 }], starterQualificationWrites as never)
  for (const query of PEOPLE_TYPED) push('peopleSearch', `typed ${JSON.stringify(query)}`, [{ people: PEOPLE, query }], peopleSearch as never)
  for (const [field, text, pending] of PEOPLE_FILTERED)
    push('peopleFilter', `${field} ${JSON.stringify(text)}${pending ? ', Pending' : ''}`, [{ people: PEOPLE, field, text, ...(pending ? { pending } : {}) }], peopleFilter as never)
  for (const text of ['ann', ' ', '']) push('peopleFilterLine', `text ${JSON.stringify(text)}`, ['startDate', text], peopleFilterLine as never)
  return out
}
