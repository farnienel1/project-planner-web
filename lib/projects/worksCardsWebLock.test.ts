/**
 * P19 Part A: what the web Projects / Small works cards show today (progress ring, days chip, type label, manager
 * line) and what the list search matches. Recorded (against the old web helpers) before the rules moved into the rulebook (1.122.0); the same
 * table passes after the move against the rulebook functions web now calls, so web shows exactly what it showed.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { LONDON_TIME_ZONE } from '../orgTime/zoneTime.ts'
import { stableManagerId } from '../canonical/staffAccess.ts'
import { jobManagerDisplayName, jobTypeDisplay, worksCardDeadline, worksCardProgress, worksListSearch } from '../canonical/worksCards.ts'
import type { Project } from '../../types/index.ts'

const NEW_YORK = 'America/New_York'

/** What `WorkCard` computes for one job: the ring percent and the days chip. */
function webCard(start: string, end: string, isLive: boolean, nowIso: string, timeZone: string) {
  const now = new Date(nowIso)
  const project = { id: 'p', isLive, startDate: new Date(start), endDate: new Date(end) }
  return { percent: worksCardProgress(project, now, timeZone), label: worksCardDeadline(project, now, timeZone).label }
}

type CardCase = { name: string; start: string; end: string; isLive?: boolean; now: string; zone?: string; percent: number; label: string }

const NOW = '2026-12-08T10:00:00.000Z'

export const CARD_CASES: CardCase[] = [
  { name: 'part way through', start: '2026-12-01T00:00:00.000Z', end: '2026-12-11T00:00:00.000Z', now: NOW, percent: 70, label: '3 days left' },
  { name: 'rounds half up (1 of 8 days)', start: '2026-12-07T00:00:00.000Z', end: '2026-12-15T00:00:00.000Z', now: NOW, percent: 13, label: '7 days left' },
  { name: 'upcoming', start: '2026-12-10T00:00:00.000Z', end: '2026-12-20T00:00:00.000Z', now: NOW, percent: 0, label: '12 days left' },
  { name: 'today is the start', start: '2026-12-08T00:00:00.000Z', end: '2026-12-18T00:00:00.000Z', now: NOW, percent: 0, label: '10 days left' },
  { name: 'today is the end', start: '2026-12-01T00:00:00.000Z', end: '2026-12-08T00:00:00.000Z', now: NOW, percent: 100, label: 'Ends today' },
  { name: 'one day left', start: '2026-12-01T00:00:00.000Z', end: '2026-12-09T00:00:00.000Z', now: NOW, percent: 88, label: '1 day left' },
  { name: '14 days left', start: '2026-12-01T00:00:00.000Z', end: '2026-12-22T00:00:00.000Z', now: NOW, percent: 33, label: '14 days left' },
  { name: '15 days left', start: '2026-12-01T00:00:00.000Z', end: '2026-12-23T00:00:00.000Z', now: NOW, percent: 32, label: '15 days left' },
  { name: 'past the end, still live', start: '2026-11-01T00:00:00.000Z', end: '2026-12-05T00:00:00.000Z', now: NOW, percent: 100, label: 'Completed' },
  { name: 'inactive before its end (closed early)', start: '2026-12-01T00:00:00.000Z', end: '2026-12-20T00:00:00.000Z', isLive: false, now: NOW, percent: 100, label: 'Inactive' },
  { name: 'inactive past its end', start: '2026-11-01T00:00:00.000Z', end: '2026-12-05T00:00:00.000Z', isLive: false, now: NOW, percent: 100, label: 'Inactive' },
  { name: 'one-day job today', start: '2026-12-08T00:00:00.000Z', end: '2026-12-08T00:00:00.000Z', now: NOW, percent: 100, label: 'Ends today' },
  { name: 'one-day job later', start: '2026-12-10T00:00:00.000Z', end: '2026-12-10T00:00:00.000Z', now: NOW, percent: 0, label: '2 days left' },
  { name: 'start after end, before both', start: '2026-12-20T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z', now: NOW, percent: 0, label: 'Completed' },
  { name: 'start after end, after both', start: '2026-12-03T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z', now: NOW, percent: 100, label: 'Completed' },
  { name: 'no dates stored (the store reads both as now)', start: NOW, end: NOW, now: NOW, percent: 100, label: 'Ends today' },
  { name: 'organisation in London: the end day is today', start: '2026-12-01T12:00:00.000Z', end: '2026-12-08T12:00:00.000Z', now: '2026-12-08T03:00:00.000Z', percent: 100, label: 'Ends today' },
  { name: 'organisation in New York: still the day before', start: '2026-12-01T12:00:00.000Z', end: '2026-12-08T12:00:00.000Z', now: '2026-12-08T03:00:00.000Z', zone: NEW_YORK, percent: 86, label: '1 day left' },
  { name: 'London clocks go forward (29 Mar)', start: '2026-03-28T00:00:00.000Z', end: '2026-03-31T00:00:00.000Z', now: '2026-03-29T23:30:00.000Z', percent: 67, label: '1 day left' },
  { name: 'London clocks go back (25 Oct)', start: '2026-10-24T23:00:00.000Z', end: '2026-10-26T00:00:00.000Z', now: '2026-10-25T23:30:00.000Z', percent: 0, label: '1 day left' },
]

test('P19 lock: the card ring percent and days chip web shows today', () => {
  for (const row of CARD_CASES) {
    const got = webCard(row.start, row.end, row.isLive ?? true, row.now, row.zone ?? LONDON_TIME_ZONE)
    assert.deepEqual(got, { percent: row.percent, label: row.label }, row.name)
  }
})

export const TYPE_CASES: Array<{ jobType: string; customJobType?: string; label: string }> = [
  { jobType: 'CAT A', label: 'CAT A' },
  { jobType: 'Small Works', label: 'Small Works' },
  { jobType: 'smallWorks', label: 'Small Works' },
  { jobType: ' cat a ', label: 'CAT A' },
  { jobType: 'catA', customJobType: '', label: 'CAT A' },
  { jobType: 'CAT A', customJobType: 'Decarbonisation', label: 'Decarbonisation' },
  { jobType: 'CAT A', customJobType: 'De-Carbonisation', label: 'De-Carbonisation' },
  { jobType: 'CAT A', customJobType: 'cat_b', label: 'CAT B' },
  { jobType: 'CAT A', customJobType: 'new build', label: 'new build' },
  { jobType: 'CAT A', customJobType: '  Fit Out  ', label: 'Fit Out' },
  { jobType: 'Maintenance', customJobType: 'maintenance', label: 'Maintenance' },
  { jobType: 'New Build', label: 'New Build' },
  { jobType: 'regular', label: 'regular' },
  { jobType: '', label: '' },
]

test('P19 lock: the card type label web shows today', () => {
  for (const row of TYPE_CASES) {
    assert.equal(jobTypeDisplay(row).label, row.label, `${row.jobType} / ${row.customJobType}`)
  }
})

const catalogue = [
  { id: 'mgr-1', firstName: 'Ada', lastName: 'North', email: 'ada@example.test', isActive: true },
  { id: 'mgr-2', firstName: 'Ben', lastName: 'South', email: 'ben@example.test', isActive: true },
  { id: 'cat-row-carl', firstName: 'Carl', lastName: 'Row', email: 'CARL@example.test', isActive: true },
]
const accounts = [
  { id: 'mgr-1', firstName: 'Ada', surname: 'North', email: 'ada@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'mgr-2', firstName: 'Ben', surname: 'South', email: 'ben@example.test', isActive: false, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'user-carl', firstName: 'Carl', surname: 'Row', email: 'carl@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { adminAccess: true } },
  { id: 'aaaaaaaa-1111-2222-3333-444444444444', firstName: 'Dee', surname: 'Case', email: 'dee@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'other-org', firstName: 'Eve', surname: 'Away', email: 'eve@example.test', isActive: true, passwordSet: true, organizationId: 'org-2', permissions: { manager: true } },
]

export const MANAGER_CASES: Array<{ name: string; job: { managerId?: string; managerIds?: string[]; manager?: { name: string; email: string } }; roster: 'none' | 'catalogue' | 'full'; label: string }> = [
  { name: 'no manager stored', job: { manager: { name: '', email: '' } }, roster: 'full', label: '—' },
  { name: 'placeholder name only', job: { manager: { name: 'Project Manager', email: '' } }, roster: 'full', label: '—' },
  { name: 'legacy name only', job: { manager: { name: 'J Smith', email: '' } }, roster: 'full', label: 'J Smith' },
  { name: 'two managers, catalogue only (users not loaded)', job: { managerId: 'mgr-1', managerIds: ['mgr-1', 'mgr-2'], manager: { name: 'Custom', email: '' } }, roster: 'catalogue', label: 'Ada North, Ben South' },
  { name: 'an inactive manager is left out', job: { managerId: 'mgr-1', managerIds: ['mgr-1', 'mgr-2'], manager: { name: 'Ada North', email: '' } }, roster: 'full', label: 'Ada North' },
  { name: 'only a former manager: no legacy fallback', job: { managerIds: ['mgr-2'], manager: { name: 'Ben South', email: '' } }, roster: 'full', label: '—' },
  { name: 'catalogue row linked by email (other case)', job: { managerIds: ['cat-row-carl'], manager: { name: 'Custom', email: '' } }, roster: 'full', label: 'Carl Row' },
  { name: 'catalogue row by its iOS stable id', job: { managerIds: ['STABLE:cat-row-carl'] }, roster: 'full', label: 'Carl Row' },
  { name: 'user: prefix from the web picker', job: { managerIds: ['user:user-carl'] }, roster: 'full', label: 'Carl Row' },
  { name: 'account id in other letter case', job: { managerIds: ['AAAAAAAA-1111-2222-3333-444444444444'] }, roster: 'full', label: 'Dee Case' },
  { name: 'account id stored without dashes', job: { managerIds: ['aaaaaaaa111122223333444444444444'] }, roster: 'full', label: 'Dee Case' },
  { name: 'primary not in the list comes first', job: { managerId: 'user-carl', managerIds: ['mgr-1'] }, roster: 'full', label: 'Carl Row, Ada North' },
  { name: 'same person twice is named once', job: { managerIds: ['user-carl', 'cat-row-carl'] }, roster: 'full', label: 'Carl Row' },
  { name: 'id nobody loaded falls back to the legacy name', job: { managerIds: ['ghost-id'], manager: { name: 'Old Name', email: '' } }, roster: 'full', label: 'Old Name' },
  { name: 'somebody of this company whose own company is another one is named', job: { managerIds: ['other-org'], manager: { name: '', email: '' } }, roster: 'full', label: 'Eve Away' },
]

test('P19 lock: the card manager line web shows today', () => {
  for (const row of MANAGER_CASES) {
    const ids = (row.job.managerIds ?? []).map((id) => (id.startsWith('STABLE:') ? stableManagerId(id.slice(7)) : id))
    const job = { ...row.job, ...(row.job.managerIds ? { managerIds: ids } : {}) }
    const users = row.roster === 'full' ? accounts : []
    const managers = row.roster === 'none' ? [] : catalogue
    assert.equal(jobManagerDisplayName(job, { managers, users, organizationId: 'org-1' }) || '—', row.label, row.name)
  }
})

const searchJobs = [
  {
    id: 'a',
    jobNumber: 'C646',
    siteName: 'Café Royal',
    addressLine1: '1 High Street',
    addressLine2: 'Unit 2',
    townCity: 'London',
    postcode: 'SW1X 9HR',
    client: { id: 'c1', name: 'Acme Ltd' },
  },
  {
    id: 'b',
    jobNumber: 'SW-12',
    siteName: 'Mill',
    addressLine1: '',
    townCity: '',
    postcode: '',
    siteAddress: '5 Mill Lane, Leeds',
    client: { id: 'c2', name: 'Bolt & Co' },
    usesMapPinForLocation: true,
    latitude: 51.50722,
    longitude: -0.1275,
  },
  {
    // As the web store reads it (`parseJobDocument` builds `siteAddress` from the lines, joined by ", ").
    id: 'c',
    jobNumber: 'P-7',
    siteName: 'Depot',
    addressLine1: '1 High Street',
    addressLine2: 'Unit 2',
    townCity: 'London',
    postcode: 'SW1X 9HR',
    siteAddress: '1 High Street, Unit 2, London, SW1X 9HR',
    client: { id: 'c3', name: 'Zed' },
  },
] as unknown as Project[]

export const SEARCH_CASES: Array<{ query: string; ids: string[] }> = [
  { query: '', ids: ['a', 'b', 'c'] },
  { query: '   ', ids: ['a', 'b', 'c'] },
  { query: 'c646', ids: ['a'] },
  { query: '  C646  ', ids: ['a'] },
  { query: 'CAFÉ', ids: ['a'] },
  { query: 'cafe', ids: [] },
  { query: 'street unit', ids: ['a', 'c'] },
  { query: 'high street london', ids: [] },
  { query: 'street, london', ids: [] },
  { query: 'unit 2, london', ids: ['c'] },
  { query: 'sw1x', ids: ['a', 'c'] },
  { query: 'acme', ids: ['a'] },
  { query: 'royal acme', ids: [] },
  { query: 'lane, leeds', ids: ['b'] },
  { query: 'sw', ids: ['a', 'b', 'c'] },
  { query: '51.507', ids: [] },
  { query: 'bolt &', ids: ['b'] },
]

test('P19 lock: what the list search matches on web today', () => {
  for (const row of SEARCH_CASES) {
    assert.deepEqual(worksListSearch(searchJobs, row.query).map((job) => job.id), row.ids, JSON.stringify(row.query))
  }
})
