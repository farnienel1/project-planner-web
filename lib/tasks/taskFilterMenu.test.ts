import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { pruneTaskFilters, TASK_NO_FILTERS, taskPersonKeys } from '@/lib/canonical'
import { moveBrowserTaskFilters, rememberedTaskFilters, taskFilterLocationLabel, taskFiltersKey, withSelected } from './taskFilterMenu'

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

test('the filters are remembered for each company; the first one opened starts from those kept for the whole browser before', () => {
  const kept = new Map<string, string>([['pp.tasks.filters.main', JSON.stringify({ projectId: 'JOB-1', priority: 'High' })]])
  const read = (key: string) => kept.get(key) ?? null
  assert.deepEqual(rememberedTaskFilters(read, 'org-a', 'main'), { ...TASK_NO_FILTERS, projectId: 'JOB-1', priority: 'High' })
  kept.set(taskFiltersKey('org-a', 'main'), JSON.stringify({ projectId: 'JOB-2' }))
  kept.set(taskFiltersKey('org-b', 'main'), JSON.stringify(TASK_NO_FILTERS))
  assert.equal(rememberedTaskFilters(read, 'org-a', 'main').projectId, 'JOB-2')
  assert.deepEqual(rememberedTaskFilters(read, 'org-b', 'main'), TASK_NO_FILTERS)
  // A job's own tab never has a job filter, and nothing is read before the company is known.
  kept.set(taskFiltersKey('org-a', 'location'), JSON.stringify({ projectId: 'JOB-2', due: 'week' }))
  assert.deepEqual(rememberedTaskFilters(read, 'org-a', 'location'), { ...TASK_NO_FILTERS, due: 'week' })
  assert.deepEqual(rememberedTaskFilters(read, null, 'main'), TASK_NO_FILTERS)
  assert.deepEqual(rememberedTaskFilters(() => '{', 'org-a', 'main'), TASK_NO_FILTERS)
})

test('the filters kept for the whole browser go to the first company opened, and no other company starts from them', () => {
  const kept = new Map<string, string>([
    ['pp.tasks.filters.main', JSON.stringify({ priority: 'High' })],
    ['pp.tasks.filters.location', JSON.stringify({ due: 'week' })],
  ])
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) }
  moveBrowserTaskFilters(storage, 'org-a')
  moveBrowserTaskFilters(storage, 'org-b')
  const of = (organizationId: string, mode: 'main' | 'location') => rememberedTaskFilters(storage.getItem, organizationId, mode)
  assert.deepEqual([of('org-a', 'main').priority, of('org-a', 'location').due], ['High', 'week'])
  assert.deepEqual([of('org-b', 'main'), of('org-b', 'location')], [TASK_NO_FILTERS, TASK_NO_FILTERS])
  assert.deepEqual([...kept.keys()].sort(), [taskFiltersKey('org-a', 'location'), taskFiltersKey('org-a', 'main')])
  // A company that has its own keeps them; the old ones still go.
  kept.set('pp.tasks.filters.main', JSON.stringify({ priority: 'Low' }))
  moveBrowserTaskFilters(storage, 'org-a')
  assert.deepEqual([of('org-a', 'main').priority, kept.has('pp.tasks.filters.main')], ['High', false])
  assert.match(readFileSync(new URL('../../components/tasks/upgrade/TaskList.tsx', import.meta.url), 'utf8'), /moveBrowserTaskFilters\(window\.localStorage, organizationId\)/)
})

test('the task list gives the person keys, so a filter on somebody whose row is gone goes; an inactive person\'s stays', () => {
  const source = readFileSync(new URL('../../components/tasks/upgrade/TaskList.tsx', import.meta.url), 'utf8')
  assert.match(source, /pruneTaskFilters\(filters, \{[^}]*personKeys: ws\.personKeys/)
  const filters = { ...TASK_NO_FILTERS, assigneeKey: 'account:u-gone' }
  const offered = { loaded: true, locations, creators: [], personKeys: { 'u-pat': 'account:u-pat' } }
  assert.equal(pruneTaskFilters(filters, offered).assigneeKey, '')
  assert.equal(pruneTaskFilters({ ...filters, assigneeKey: 'account:u-pat' }, offered).assigneeKey, 'account:u-pat')
  // Inactive or shown as "Deleted user": the row is still there, so is the key.
  const { keys } = taskPersonKeys({
    managers: [],
    operatives: [{ id: 'op-1', email: 'jo@example.com', isActive: false }],
    roster: [{ id: 'u-jo', email: 'jo@example.com', isActive: false }, { id: 'u-del', email: '', firstName: 'Deleted', surname: 'user', isActive: false }],
  } as never)
  for (const id of ['u-jo', 'u-del']) {
    const key = keys[id]
    assert.ok(key, id)
    assert.equal(pruneTaskFilters({ ...filters, assigneeKey: key }, { ...offered, personKeys: keys }).assigneeKey, key)
  }
})
