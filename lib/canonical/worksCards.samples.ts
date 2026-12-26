/**
 * Contract fixtures for the job list cards (rulebook 1.122.0 §21, P19 Part A). Not packed for iOS: the cases (plain
 * JSON in, what the rulebook returns) are written into `cross-platform-contract.json` as `worksCards`, which iOS
 * (`CrossPlatformContractTests`) and Android run through the packed script and their own call sites.
 *
 * Jobs are shaped as `parseJobDocument` returns them (`startDayKey` / `startMs`, `endDayKey` / `endMs`, `managerName`,
 * `client.name`, `siteAddress` built from the lines); `now` is epoch milliseconds unless the case says otherwise.
 */

import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { stableManagerId } from './staffAccess'
import {
  jobManagerDisplayName,
  jobManagerDisplayNames,
  jobTypeDisplay,
  worksCardDeadline,
  worksCardProgress,
  worksCards,
  worksListSearch,
  type JobManagerRoster,
} from './worksCards'
import type { WorksListJob } from './worksLists'

export type WorksCardContractCall =
  | 'worksCardProgress'
  | 'worksCardDeadline'
  | 'jobTypeDisplay'
  | 'jobManagerDisplayName'
  | 'jobManagerDisplayNames'
  | 'worksListSearch'
  | 'worksCards'

export type WorksCardContractCase = { name: string; call: WorksCardContractCall; args: unknown[]; expected: unknown }

const LONDON = 'Europe/London'
const NEW_YORK = 'America/New_York'
const NOW = Date.parse('2026-12-08T10:00:00.000Z')

/** A job as `parseJobDocument` gives it: day keys and organisation-zone midnight in ms (null when not stored). */
function datedJob(start: string | null, end: string | null, extra: Record<string, unknown> = {}, zone = LONDON): WorksListJob {
  const ms = (key: string | null) => (key ? dateFromDayKeyInZone(key, zone).getTime() : null)
  return { id: 'job-1', collection: 'projects', isLive: true, startDayKey: start, startMs: ms(start), endDayKey: end, endMs: ms(end), ...extra }
}

type DayCase = { name: string; job: WorksListJob; now: unknown; zone?: string }

const DAY_CASES: DayCase[] = [
  { name: 'part way through', job: datedJob('2026-12-01', '2026-12-11'), now: NOW },
  { name: 'rounds half up (1 of 8 days)', job: datedJob('2026-12-07', '2026-12-15'), now: NOW },
  { name: 'upcoming', job: datedJob('2026-12-10', '2026-12-20'), now: NOW },
  { name: 'today is the start', job: datedJob('2026-12-08', '2026-12-18'), now: NOW },
  { name: 'today is the end', job: datedJob('2026-12-01', '2026-12-08'), now: NOW },
  { name: 'one day left', job: datedJob('2026-12-01', '2026-12-09'), now: NOW },
  { name: '14 days left (soon)', job: datedJob('2026-12-01', '2026-12-22'), now: NOW },
  { name: '15 days left (ok)', job: datedJob('2026-12-01', '2026-12-23'), now: NOW },
  { name: 'past the end, still live (Completed, never overdue)', job: datedJob('2026-11-01', '2026-12-05'), now: NOW },
  { name: 'closed early (inactive before its end)', job: datedJob('2026-12-01', '2026-12-20', { isLive: false }), now: NOW },
  { name: 'inactive past its end', job: datedJob('2026-11-01', '2026-12-05', { isLive: false }), now: NOW },
  { name: 'one-day job today', job: datedJob('2026-12-08', '2026-12-08'), now: NOW },
  { name: 'one-day job later', job: datedJob('2026-12-10', '2026-12-10'), now: NOW },
  { name: 'start after end, before both', job: datedJob('2026-12-20', '2026-12-01'), now: NOW },
  { name: 'start after end, after both', job: datedJob('2026-12-03', '2026-12-01'), now: NOW },
  { name: 'no start and no end stored', job: datedJob(null, null), now: NOW },
  { name: 'no end stored', job: datedJob('2026-12-01', null), now: NOW },
  { name: 'no start stored', job: datedJob(null, '2026-12-11'), now: NOW },
  { name: 'ms only (no day keys), London', job: { id: 'job-1', isLive: true, startMs: Date.parse('2026-12-01T12:00:00.000Z'), endMs: Date.parse('2026-12-08T12:00:00.000Z') }, now: Date.parse('2026-12-08T03:00:00.000Z') },
  { name: 'ms only (no day keys), organisation in New York', job: { id: 'job-1', isLive: true, startMs: Date.parse('2026-12-01T12:00:00.000Z'), endMs: Date.parse('2026-12-08T12:00:00.000Z') }, now: Date.parse('2026-12-08T03:00:00.000Z'), zone: NEW_YORK },
  { name: 'London clocks go forward (Sunday 29 March)', job: datedJob('2026-03-28', '2026-03-31'), now: Date.parse('2026-03-29T23:30:00.000Z') },
  { name: 'London clocks go back (Sunday 25 October)', job: datedJob('2026-10-25', '2026-10-26'), now: Date.parse('2026-10-25T23:30:00.000Z') },
  { name: 'New York clocks go forward (Sunday 8 March)', job: datedJob('2026-03-01', '2026-03-15', {}, NEW_YORK), now: Date.parse('2026-03-08T07:30:00.000Z'), zone: NEW_YORK },
  { name: 'now as an ISO string', job: datedJob('2026-12-01', '2026-12-11'), now: '2026-12-08T10:00:00.000Z' },
  { name: 'now as a day key', job: datedJob('2026-12-01', '2026-12-11'), now: '2026-12-08' },
]

const TYPE_JOBS: Array<{ name: string; job: Record<string, unknown> }> = [
  { name: 'CAT A', job: { jobType: 'CAT A', customJobType: null } },
  { name: 'CAT B', job: { jobType: 'CAT B', customJobType: null } },
  { name: 'Maintenance', job: { jobType: 'Maintenance', customJobType: null } },
  { name: 'Small Works', job: { jobType: 'Small Works', customJobType: null } },
  { name: 'enum spelling smallWorks', job: { jobType: 'smallWorks', customJobType: null } },
  { name: 'stored with spaces and lower case', job: { jobType: ' cat a ', customJobType: null } },
  { name: 'small works document stored as CAT A (collection not read)', job: { collection: 'smallWorks', jobType: 'CAT A', customJobType: null } },
  { name: 'custom Decarbonisation', job: { jobType: 'CAT A', customJobType: 'Decarbonisation' } },
  { name: 'custom De-Carbonisation as typed', job: { jobType: 'CAT A', customJobType: 'De-Carbonisation' } },
  { name: 'custom enum spelling cat_b', job: { jobType: 'CAT A', customJobType: 'cat_b' } },
  { name: 'custom New Build', job: { jobType: 'CAT A', customJobType: 'New Build' } },
  { name: 'custom with spaces kept as typed', job: { jobType: 'CAT A', customJobType: 'new  build' } },
  { name: 'custom trimmed', job: { jobType: 'CAT A', customJobType: '  Fit Out  ' } },
  { name: 'unknown stored type is shown, not read as CAT A', job: { jobType: 'regular', customJobType: null } },
  { name: 'unknown stored type New Build', job: { jobType: 'New Build', customJobType: null } },
  { name: 'type held as a { rawValue } map', job: { jobType: { rawValue: 'CAT B' }, customJobType: null } },
  { name: 'no type stored', job: { jobType: '', customJobType: null } },
]

const CATALOGUE = [
  { id: 'mgr-1', firstName: 'Ada', lastName: 'North', email: 'ada@example.test', isActive: true },
  { id: 'mgr-2', firstName: 'Ben', lastName: 'South', email: 'ben@example.test', isActive: true },
  { id: 'cat-row-carl', firstName: 'Carl', lastName: 'Row', email: 'CARL@example.test', isActive: true },
]
const USERS = [
  { id: 'mgr-1', firstName: 'Ada', surname: 'North', email: 'ada@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'mgr-2', firstName: 'Ben', surname: 'South', email: 'ben@example.test', isActive: false, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'user-carl', firstName: 'Carl', surname: 'Row', email: 'carl@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { adminAccess: true } },
  { id: 'aaaaaaaa-1111-2222-3333-444444444444', firstName: 'Dee', surname: 'Case', email: 'dee@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'op-fay', firstName: 'Fay', surname: 'Field', email: 'fay@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { operativeMode: true } },
  { id: 'other-org', firstName: 'Eve', surname: 'Away', email: 'eve@example.test', isActive: true, passwordSet: true, organizationId: 'org-2', permissions: { manager: true } },
]
const FULL: JobManagerRoster = { managers: CATALOGUE, users: USERS, organizationId: 'org-1' }
const CATALOGUE_ONLY: JobManagerRoster = { managers: CATALOGUE, users: [], organizationId: 'org-1' }

const MANAGER_JOBS: Array<{ name: string; job: Record<string, unknown>; roster: JobManagerRoster }> = [
  { name: 'no manager stored', job: { managerId: null, managerIds: [], managerName: null }, roster: FULL },
  { name: 'placeholder name only', job: { managerIds: [], managerName: 'Custom' }, roster: FULL },
  { name: 'stored name only', job: { managerIds: [], managerName: 'J Smith' }, roster: FULL },
  { name: 'two managers, users not loaded (catalogue names)', job: { managerId: 'mgr-1', managerIds: ['mgr-1', 'mgr-2'], managerName: null }, roster: CATALOGUE_ONLY },
  { name: 'an inactive manager is left out', job: { managerId: 'mgr-1', managerIds: ['mgr-1', 'mgr-2'], managerName: 'Ada North' }, roster: FULL },
  { name: 'only a former manager: stored name not used', job: { managerIds: ['mgr-2'], managerName: 'Ben South' }, roster: FULL },
  { name: 'an operative now is not named', job: { managerIds: ['op-fay'], managerName: null }, roster: FULL },
  { name: 'catalogue row linked by email in other letter case', job: { managerIds: ['cat-row-carl'], managerName: null }, roster: FULL },
  { name: 'catalogue row by its iOS stable id', job: { managerIds: [stableManagerId('cat-row-carl')], managerName: null }, roster: FULL },
  { name: 'user: prefix from the web picker', job: { managerIds: ['user:user-carl'], managerName: null }, roster: FULL },
  { name: 'account id in other letter case', job: { managerIds: ['AAAAAAAA-1111-2222-3333-444444444444'], managerName: null }, roster: FULL },
  { name: 'account id stored without dashes', job: { managerIds: ['aaaaaaaa111122223333444444444444'], managerName: null }, roster: FULL },
  { name: 'primary not in the list comes first', job: { managerId: 'user-carl', managerIds: ['mgr-1'], managerName: null }, roster: FULL },
  { name: 'same person under two ids is named once', job: { managerIds: ['user-carl', 'cat-row-carl'], managerName: null }, roster: FULL },
  { name: 'an id nobody loaded: the stored name', job: { managerIds: ['ghost-id'], managerName: 'Old Name' }, roster: FULL },
  { name: 'somebody of this company whose own company is another one is named', job: { managerIds: ['other-org'], managerName: null }, roster: FULL },
]

const SEARCH_JOBS = [
  { id: 'a', jobNumber: 'C646', siteName: 'Café Royal', addressLine1: '1 High Street', addressLine2: 'Unit 2', townCity: 'London', postcode: 'SW1X 9HR', siteAddress: '1 High Street, Unit 2, London, SW1X 9HR', client: { id: 'c1', name: 'Acme Ltd' } },
  { id: 'b', jobNumber: 'SW-12', siteName: 'Mill', addressLine1: '', addressLine2: null, townCity: '', postcode: '', siteAddress: '5 Mill Lane, Leeds', client: { id: 'c2', name: 'Bolt & Co' }, usesMapPinForLocation: true, latitude: 51.50722, longitude: -0.1275 },
  { id: 'c', jobNumber: '4521', siteName: 'Depot', addressLine1: '9 Dock Road', addressLine2: null, townCity: 'Hull', postcode: 'HU1 1AA', siteAddress: 'Old yard', client: { id: 'c3', name: '' } },
]
const SEARCH_QUERIES = ['', '   ', 'c646', '  C646  ', 'CAFÉ', 'cafe', 'street unit', 'high street london', 'unit 2, london', 'sw1x', 'acme', 'royal acme', 'lane, leeds', 'sw', '51.507', 'bolt &', '4521', 'old yard', 'dock road hull', 'unknown client']

export function worksCardContractCases(): WorksCardContractCase[] {
  const out: WorksCardContractCase[] = []
  const add = (name: string, call: WorksCardContractCall, args: unknown[], result: unknown) =>
    out.push({ name, call, args, expected: JSON.parse(JSON.stringify(result)) })
  for (const row of DAY_CASES) {
    const zone = row.zone ?? LONDON
    add(row.name, 'worksCardProgress', [row.job, row.now, zone], worksCardProgress(row.job, row.now, zone))
    add(row.name, 'worksCardDeadline', [row.job, row.now, zone], worksCardDeadline(row.job, row.now, zone))
  }
  for (const row of TYPE_JOBS) add(row.name, 'jobTypeDisplay', [row.job], jobTypeDisplay(row.job))
  for (const row of MANAGER_JOBS) {
    add(row.name, 'jobManagerDisplayName', [row.job, row.roster], jobManagerDisplayName(row.job, row.roster))
    add(row.name, 'jobManagerDisplayNames', [row.job, row.roster], jobManagerDisplayNames(row.job, row.roster))
  }
  // A whole list in one go: the same jobs, in one call per roster.
  const listed = [...MANAGER_JOBS.map(({ job }, at) => ({ ...DAY_CASES[at % DAY_CASES.length]!.job, ...TYPE_JOBS[at % TYPE_JOBS.length]!.job, ...job })), null] as Array<WorksListJob | null>
  for (const [name, roster] of [['everyone loaded', FULL], ['users not loaded', CATALOGUE_ONLY], ['nobody loaded', {}]] as const) {
    const input = JSON.parse(JSON.stringify({ jobs: listed, roster, now: '2026-12-09', timeZone: LONDON }))
    add(`a list, ${name}`, 'worksCards', [input], worksCards(input))
  }
  for (const query of SEARCH_QUERIES) {
    add(`search ${JSON.stringify(query)}`, 'worksListSearch', [SEARCH_JOBS, query], worksListSearch(SEARCH_JOBS, query).map((job) => job.id))
  }
  return out
}
