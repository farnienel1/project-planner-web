/** What the set-up's own steps save after payment, by web's real code on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { GuidedSetupData } from '../../components/setup/GuidedOrgSetup.tsx'
import { loadWithFakeFirestore, refused, resetFirestore, store } from '../testing/firestoreFake.ts'
import { guidedClientName, guidedSetupSkipping, guidedSetupSummary } from './guidedSetupComplete.ts'

const { persistGuidedSetupDraftIfNeeded } = loadWithFakeFirestore<typeof import('./persistGuidedSetup.ts')>('../orgSetup/persistGuidedSetup.ts')

const ORG = 'organizations/org-a'
const nothing = (): GuidedSetupData => ({
  project: { jobNumber: '', siteName: '', jobType: 'CAT A', startDate: '', endDate: '', clientName: '' },
  client: { name: '', email: '', phone: '' },
  subcontractor: { name: '', tradeType: '', website: '', address: '', contactName: '', contactEmail: '', contactNumber: '' },
  wholesaler: { name: '', trade: '', address: '', accountNumber: '', contactName: '', contactEmail: '' },
  qualification: { name: '', hasEndDate: false },
  jobType: { name: '' },
})
const tower = { jobNumber: 'P-001', siteName: 'Tower One', jobType: 'CAT B', startDate: '2026-07-06', endDate: '2026-08-31', clientName: 'Big Client' }
const paid = async (draft: Partial<GuidedSetupData>, countryCode = 'GB') => {
  resetFirestore({ 'users/ann': { organizationId: 'org-a' }, [ORG]: { name: 'A', countryCode, members: { ann: 'admin' }, guidedSetupDraft: { ...nothing(), ...draft } } })
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann')
}
const rows = (name: string) => [...store].filter(([path]) => path.startsWith(`${ORG}/${name}/`)).map(([, data]) => data as Record<string, unknown>)
const names = (name: string) => rows(name).map((row) => row.name)

beforeEach(() => resetFirestore())

test('a skipped project drops nothing else that was typed', async () => {
  await paid({
    client: { name: 'Big Client', email: 'c@x.test', phone: '' },
    subcontractor: { ...nothing().subcontractor, name: 'Drylining Co', tradeType: 'Drylining' },
    wholesaler: { ...nothing().wholesaler, name: 'City Electrical', contactName: 'Joe', contactEmail: 'joe@x.test' },
    qualification: { name: 'ECS Gold', hasEndDate: false },
    jobType: { name: 'Refurb' },
  })
  assert.deepEqual([rows('projects').length, rows('smallWorks').length], [0, 0])
  assert.deepEqual([names('clients'), names('subcontractors'), names('wholesalers')], [['Big Client'], ['Drylining Co'], ['City Electrical']])
  assert.ok(names('qualifications').includes('ECS Gold'))
  assert.deepEqual((store.get(`${ORG}/settings/jobTypes`) as { jobTypes: string[] }).jobTypes, ['Refurb'], 'not the type of a project that is not there')
  const org = store.get(ORG) as Record<string, unknown>
  assert.ok(org.guidedSetupPersistedAt && org.teamOnboarding && org.guidedSetupDraft === null)
})

test('each step skipped alone leaves the others as they are', async () => {
  await paid({ project: tower })
  assert.deepEqual([rows('projects').map((row) => row.siteName), names('clients')], [['Tower One'], ['Big Client']], 'the project brings its own client')
  assert.deepEqual([names('subcontractors'), names('wholesalers'), names('qualifications').includes('')], [[], [], false])
  await paid({ project: tower, client: { name: 'Other Client', email: '', phone: '' } })
  assert.deepEqual(names('clients').sort(), ['Big Client', 'Other Client'])
})

test('everything skipped: nothing is made, and it is not tried again', async () => {
  await paid({})
  assert.deepEqual(['projects', 'clients', 'subcontractors', 'wholesalers', 'qualifications', 'settings'].map((name) => rows(name).length), [0, 0, 0, 0, 0, 0])
  assert.equal((store.get(ORG) as Record<string, unknown>).guidedSetupDraft, null)
})

test("the first project's days are days in the company's own time zone", async () => {
  const day = (at: unknown, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format((at as { toDate: () => Date }).toDate())
  for (const [country, zone] of [['GB', 'Europe/London'], ['US', 'America/New_York'], ['AU', 'Australia/Sydney']]) {
    await paid({ project: tower }, country)
    const [job] = rows('projects')
    assert.deepEqual([day(job.startDate, zone), day(job.endDate, zone)], ['2026-07-06', '2026-08-31'], country)
  }
})

const everything = (): GuidedSetupData => ({
  project: tower,
  client: { name: 'Other Client', email: '', phone: '' },
  subcontractor: { ...nothing().subcontractor, name: 'Drylining Co', tradeType: 'Drylining' },
  wholesaler: { ...nothing().wholesaler, name: 'City Electrical' },
  qualification: { name: 'Site Induction', hasEndDate: false },
  jobType: { name: 'Refurb' },
})
const LISTS = ['projects', 'clients', 'subcontractors', 'wholesalers']
const counts = () => [...LISTS.map((name) => rows(name).length), names('qualifications').filter((name) => name === 'Site Induction').length]
const ONE_EACH = [1, 2, 1, 1, 1]
const company = (more: Record<string, unknown> = {}) => ({ 'users/ann': { organizationId: 'org-a' }, [ORG]: { name: 'A', countryCode: 'GB', creatorUserId: 'ann', members: { ann: 'admin' }, ...more } })

test('answers the company never got before payment are saved from the tab, once', async () => {
  resetFirestore(company())
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann', everything())
  assert.deepEqual(counts(), ONE_EACH)
  const saved = store.size
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann', everything())
  assert.equal(store.size, saved)
  // Typed after a first try, whose answers are the ones the company still has.
  resetFirestore(company({ guidedSetupDraft: { ...nothing(), client: { name: 'Old Client', email: '', phone: '' } } }))
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann', everything())
  assert.deepEqual(names('clients').sort(), ['Big Client', 'Other Client'])
})

test('a save that stopped halfway is finished by the next one, without doubles', async () => {
  for (const stopsAt of [`${ORG}/settings/jobTypes`, ORG]) {
    resetFirestore(company({ guidedSetupDraft: everything() }))
    refused.add(stopsAt)
    await assert.rejects(persistGuidedSetupDraftIfNeeded('org-a', 'ann'))
    refused.clear()
    assert.equal(rows('projects').length, 1, 'it had begun')
    await persistGuidedSetupDraftIfNeeded('org-a', 'ann')
    assert.deepEqual(counts(), ONE_EACH, stopsAt)
    assert.ok((store.get(ORG) as Record<string, unknown>).guidedSetupPersistedAt)
  }
  // The tab's answers go to the company first, so the dashboard can finish them.
  resetFirestore(company())
  refused.add(`${ORG}/settings/jobTypes`)
  await assert.rejects(persistGuidedSetupDraftIfNeeded('org-a', 'ann', everything()))
  refused.clear()
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann')
  assert.deepEqual(counts(), ONE_EACH)
})

test('two tabs at the same time make one of each, with an id the iPhone can read', async () => {
  resetFirestore(company({ guidedSetupDraft: everything() }))
  await Promise.all([persistGuidedSetupDraftIfNeeded('org-a', 'ann'), persistGuidedSetupDraftIfNeeded('org-a', 'ann')])
  assert.deepEqual(counts(), ONE_EACH)
  const ids = LISTS.flatMap((name) => [...store.keys()].filter((path) => path.startsWith(`${ORG}/${name}/`)).map((path) => path.split('/').pop() as string))
  for (const id of ids) assert.match(id, /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/)
  assert.equal(new Set(ids).size, ids.length)
})

test('what somebody added by hand since is not made again, and the project uses that client', async () => {
  resetFirestore({
    ...company({ guidedSetupDraft: everything() }),
    [`${ORG}/clients/c-1`]: { name: 'Big Client', email: 'typed@x.test' },
    [`${ORG}/wholesalers/w-1`]: { name: 'City Electrical', trade: 'Electrical' },
  })
  await persistGuidedSetupDraftIfNeeded('org-a', 'ann')
  assert.deepEqual(counts(), ONE_EACH)
  assert.equal((rows('projects')[0].client as { id: string }).id, 'c-1')
  assert.equal((store.get(`${ORG}/clients/c-1`) as { email: string }).email, 'typed@x.test')
})

test('another admin who opens the dashboard: the founder manages the job, and nobody becomes super admin by it', async () => {
  const teamOnboarding = { status: 'complete', addUsersGuideShown: true }
  resetFirestore({ ...company({ guidedSetupDraft: everything(), teamOnboarding }), 'users/bob': { organizationId: 'org-a' } })
  await persistGuidedSetupDraftIfNeeded('org-a', 'bob')
  assert.deepEqual([rows('projects')[0].managerId, rows('projects')[0].managerUserIds], ['ann', ['ann']])
  assert.equal(store.has('users/bob/orgMemberships/org-a'), false)
  assert.deepEqual((store.get(ORG) as Record<string, unknown>).teamOnboarding, teamOnboarding, 'the finished prompt does not come back')
})

test('Review & pay names only what will be saved', () => {
  assert.equal(guidedSetupSummary(nothing()), 'Project: — · Client: — · Job type: —')
  assert.equal(guidedSetupSummary({ ...nothing(), project: { ...tower, endDate: '' } }), 'Project: — · Client: — · Job type: —')
  assert.equal(guidedSetupSummary({ ...nothing(), project: tower }), 'Project: Tower One · Client: Big Client · Job type: CAT B')
  assert.equal(guidedClientName({ ...nothing(), client: { name: 'Solo', email: '', phone: '' } }), 'Solo')
})

test('every step that asks for something can be skipped, and a skipped one keeps nothing', () => {
  const screen = readFileSync(new URL('../../components/setup/GuidedOrgSetup.tsx', import.meta.url), 'utf8')
  const asks = [...screen.slice(screen.indexOf('function validate()'), screen.indexOf('const skippable')).matchAll(/case '(\w+)': \{/g)].map((found) => found[1])
  const skips = screen.slice(screen.indexOf('const SKIPPABLE_STEPS'), screen.indexOf('/*  Shared layout chrome'))
  assert.deepEqual(asks, ['project', 'client', 'subcontractor', 'wholesaler', 'qualification', 'jobtype'])
  for (const step of asks) assert.match(skips, new RegExp(`\\b${step}: '`), step)
  assert.match(screen, /if \(next !== data\) onChange\(next\)/)
  assert.match(screen, /skipLabel="Skip this step"/)
})

test('skipping: only that step goes, a carried-over client goes with its project, and an empty step changes nothing', () => {
  const blank = nothing()
  assert.equal(guidedSetupSkipping(blank, 'project', nothing()), blank, 'the answers of a first try are not replaced')
  const typed = { ...nothing(), project: { ...tower, endDate: '' }, jobType: { name: 'CAT C' } }
  assert.deepEqual(guidedSetupSkipping(typed, 'project', nothing()), { ...nothing(), jobType: { name: 'CAT C' } })
  const carried = { ...typed, client: { name: 'Big Client', email: '', phone: '' } }
  assert.deepEqual(guidedSetupSkipping(carried, 'project', nothing()).client, nothing().client)
  const own = { ...typed, client: { name: 'Big Client', email: 'a@b.co', phone: '' } }
  assert.deepEqual(guidedSetupSkipping(own, 'project', nothing()).client, own.client, 'filled in on its own step')
  assert.deepEqual(guidedSetupSkipping(own, 'client', nothing()).project, typed.project)
})
