import assert from 'node:assert/strict'
import test from 'node:test'
import { pruneTaskFilters, TASK_NO_FILTERS } from '@/lib/canonical'
import { taskFilterLocationLabel, withSelected } from './taskFilterMenu'

const locations = [
  { id: 'JOB-1', kind: 'project' as const, code: 'J1', name: 'Mill Lane' },
  { id: 'JOB-2', kind: 'project' as const, code: '', name: '' },
]
const options = [{ value: 'JOB-1', label: 'J1 · Mill Lane', count: 3 }]

test('a remembered job in another letter case shows its name in the menu and on the chip', () => {
  const filters = { ...TASK_NO_FILTERS, projectId: 'job-1' }
  const kept = pruneTaskFilters(filters, { loaded: true, locations, creators: [] }).projectId
  assert.equal(kept, 'job-1')
  // The select has an option with exactly the remembered value, once, so it does not fall back to "All projects".
  assert.deepEqual(withSelected(options, kept, locations), [{ value: 'job-1', label: 'J1 · Mill Lane', count: 3 }])
  assert.deepEqual(withSelected([], kept, locations), [{ value: 'job-1', label: 'J1 · Mill Lane', count: 0 }])
  assert.equal(taskFilterLocationLabel(locations, kept, 'Project'), 'J1 · Mill Lane')
})

test('everything else shows as before', () => {
  assert.equal(withSelected(options, 'JOB-1', locations), options)
  assert.equal(withSelected(options, '', locations), options)
  assert.equal(withSelected(options, 'JOB-9', locations), options)
  assert.deepEqual(withSelected(options, 'JOB-2', locations), [{ value: 'JOB-2', label: 'Untitled', count: 0 }, ...options])
  const creators = [{ value: 'account:u-pat', label: 'Pat Lee', count: 2 }]
  assert.deepEqual(withSelected([], 'account:u-pat', creators), [{ ...creators[0], count: 0 }])
  assert.equal(taskFilterLocationLabel(locations, 'JOB-2', 'Project'), 'Untitled')
  assert.equal(taskFilterLocationLabel(locations, 'JOB-9', 'Project'), 'Project')
})
