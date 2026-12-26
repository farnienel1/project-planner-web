import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  canonicalJobTypeName,
  coerceJobTypeList,
  collectionJobTypeForName,
  jobTypesOnJobsForDelete,
  mergeJobTypeCatalogues,
  scheduleWorkKindLabel,
} from './jobTypesStorage.ts'
import { jobTypeDeleteRefusal, jobTypeNameRefusal, jobTypesRecoveredFromJobs } from '../canonical/operationsDocuments.ts'
import { jobTypeDisplay } from '../canonical/worksCards.ts'

const stored = (...jobs: Array<Record<string, unknown>>) => jobs.map((data, index) => ({ id: `J${index}`, data }))

test('jobTypeNameRefusal matches iOS empty and exact-duplicate rules', () => {
  assert.equal(jobTypeNameRefusal('  ', []), 'Job type name cannot be empty')
  assert.equal(jobTypeNameRefusal('CAT A', ['CAT A']), 'This job type already exists')
  assert.equal(jobTypeNameRefusal('cat a', ['CAT A']), null)
  assert.equal(jobTypeNameRefusal('CAT B', ['CAT A']), null)
})

test('point 132: the page asks first, then says why a job type stays, and deletes nothing', async () => {
  const held = stored({ jobType: 'CAT A', customJobType: 'Heritage' })
  assert.equal(jobTypeDeleteRefusal('Heritage', await jobTypesOnJobsForDelete('ORG', held))?.reason, 'onAJob')
  assert.equal(jobTypeDeleteRefusal('Fit out', await jobTypesOnJobsForDelete('ORG', held)), null)
  const page = readFileSync('components/job-types/JobTypesScreen.tsx', 'utf8')
  const run = page.slice(page.indexOf('const handleRemove'), page.indexOf('if (!user || !canManage) return null'))
  assert.match(run, /window\.confirm\([\s\S]*await jobTypesOnJobsForDelete\(orgId, held\)\.catch\(\(\) => null\)[\s\S]*organization\?\.id !== orgId\) return\s+if \(!onJobs\) return setError\(OFFLINE_ONLINE_ONLY_MESSAGE\)\s+const refusal = jobTypeDeleteRefusal\(jobType, onJobs\)\s+if \(refusal\) \{\s+window\.alert\(`\$\{refusal\.title\}\\n\\n\$\{refusal\.message\}`\)\s+return\s+\}\s+await persist\(/)
  // Jobs that cannot be read are no "no jobs": nothing held and no answer from the server throws.
  await assert.rejects(jobTypesOnJobsForDelete('ORG', []))
})

test('schedule and card labels follow iOS custom type, not the stored CAT A enum', () => {
  assert.equal(
    scheduleWorkKindLabel({ jobType: 'CAT A', customJobType: 'De-Carbonisation' }),
    'De-Carbonisation'
  )
  assert.equal(scheduleWorkKindLabel({ jobType: 'CAT A' }), 'Project')
  assert.equal(scheduleWorkKindLabel({ jobType: 'smallWorks' }), 'Small works')
  assert.equal(scheduleWorkKindLabel({ jobType: 'Small Works', customJobType: 'Snagging' }), 'Small works')
  assert.equal(jobTypeDisplay({ jobType: 'smallWorks' }).label, 'Small Works')
  assert.equal(jobTypeDisplay({ jobType: 'CAT A', customJobType: 'De-Carbonisation' }).label, 'De-Carbonisation')
  assert.equal(jobTypeDisplay({ jobType: 'CAT A', customJobType: 'smallWorks' }).label, 'Small Works')
})

test('canonicalJobTypeName maps iOS enum aliases', () => {
  assert.equal(canonicalJobTypeName('catA'), 'CAT A')
  assert.equal(canonicalJobTypeName('CAT-A'), 'CAT A')
  assert.equal(canonicalJobTypeName('small_works'), 'Small Works')
  assert.equal(canonicalJobTypeName('Decarbonisation'), 'Decarbonisation')
  assert.equal(canonicalJobTypeName('Decarbonization'), 'Decarbonisation')
})

test('coerceJobTypeList accepts arrays, maps, and comma strings', () => {
  assert.deepEqual(coerceJobTypeList(['catA', 'Decarbonisation']), ['CAT A', 'Decarbonisation'])
  assert.deepEqual(coerceJobTypeList({ 0: 'CAT B', 1: 'Maintenance' }), ['CAT B', 'Maintenance'])
  assert.deepEqual(coerceJobTypeList('CAT A, Decarbonisation'), ['CAT A', 'Decarbonisation'])
})

test('jobTypesRecoveredFromJobs recovers names still stored on projects and small works', () => {
  assert.deepEqual(
    jobTypesRecoveredFromJobs(stored(
      { jobType: 'catA', customJobType: 'Fit-out' },
      { jobType: 'Small Works' },
      { customJobType: 'Decarbonisation' },
    )),
    ['CAT A', 'Decarbonisation', 'Fit-out', 'Small Works']
  )
})

test('jobTypesRecoveredFromJobs reads custom names from older worksType fields', () => {
  assert.deepEqual(
    jobTypesRecoveredFromJobs(stored({ worksType: 'Decarbonisation', jobType: { rawValue: 'CAT A' } })),
    ['CAT A', 'Decarbonisation']
  )
})

test('mergeJobTypeCatalogues restores CAT A and custom types such as Decarbonisation', () => {
  const merged = mergeJobTypeCatalogues(
    ['Small Works'],
    jobTypesRecoveredFromJobs(stored(
      { jobType: 'CAT A' },
      { customJobType: 'Decarbonisation' },
      { jobType: 'Small Works' },
    ))
  )
  assert.ok(merged.includes('CAT A'))
  assert.ok(merged.includes('CAT B'))
  assert.ok(merged.includes('Small Works'))
  assert.ok(merged.includes('Maintenance'))
  assert.ok(merged.includes('Decarbonisation'))
})

test('mergeJobTypeCatalogues always re-seeds CAT A even when stored and recovered lists are empty', () => {
  const merged = mergeJobTypeCatalogues([], [])
  assert.deepEqual(merged, ['CAT A', 'CAT B', 'Decarbonisation', 'Maintenance', 'Small Works'])
})

test('collectionJobTypeForName keeps iOS enum for projects vs small works', () => {
  assert.equal(collectionJobTypeForName('Decarbonisation', 'projects'), 'CAT A')
  assert.equal(collectionJobTypeForName('CAT B', 'projects'), 'CAT B')
  assert.equal(collectionJobTypeForName('Small Works', 'projects'), 'CAT A')
  assert.equal(collectionJobTypeForName('Decarbonisation', 'smallWorks'), 'Small Works')
})
