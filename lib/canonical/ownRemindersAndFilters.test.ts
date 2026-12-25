import assert from 'node:assert/strict'
import test from 'node:test'
import { FILES_ATTACHED, OWN_QUALIFICATIONS, PERSON_KEYS, REMEMBERED, LOCATIONS, CREATORS, ownReminderAndFilterCases } from './ownRemindersAndFilters.samples'
import { OWN_QUALIFICATION_REMINDERS_HEADING, ownQualificationReminders } from './ownQualificationReminders'
import { TASK_NO_FILTERS, deadlineFormOverNewer, deadlineFormValues, parseTaskFilters, pruneTaskFilters, qualificationExpiryRows, type TaskFilters } from './index'
import { deadlineSample } from './deadlinesAndTasks.samples'

let seed = 791
/** A repeatable 0 to n - 1 (the high digits of the generator: its low ones go round in circles). */
const next = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]
const some = <T>(rows: ReadonlyArray<T>): T[] => rows.filter(() => next(3) > 0)

test('P791: the iPhone’s words, the earliest expiry first, by name on one day', () => {
  assert.equal(OWN_QUALIFICATION_REMINDERS_HEADING, 'Qualification reminders')
  const again = 'Tell your manager when you have renewed it.'
  assert.deepEqual(ownQualificationReminders(OWN_QUALIFICATIONS), [
    { id: 'qual-op-1-Q-ago3', title: 'Qualification expired: Manual handling', text: `Expired 3 days ago. ${again}` },
    { id: 'qual-op-1-Q-ago1', title: 'Qualification expired: First aid', text: `Expired 1 day ago. ${again}` },
    { id: 'qual-op-1-Q-0', title: 'Qualification expiry: IPAF', text: 'Renew today — tell your manager when complete.' },
    { id: 'qual-op-1-Q-1', title: 'Qualification expiry: PASMA', text: `1 day remaining. ${again}` },
    { id: 'qual-op-1-old-Q-same', title: 'Qualification expiry: Abrasive wheels', text: `12 days remaining. ${again}` },
    { id: 'qual-op-1-Q-12', title: 'Qualification expiry: CSCS card', text: `12 days remaining. ${again}` },
  ])
})

/** The iPhone, `TasksDetailView.swift` `qualificationExpiryBannerItems`. */
function iPhoneBanners(input: typeof OWN_QUALIFICATIONS) {
  return [...qualificationExpiryRows(input)]
    .sort((a, b) => (a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : 0))
    .map((row) => {
      const days = row.daysUntilExpiry
      let subtitle: string
      if (days < 0) subtitle = `Expired ${-days} day${days === -1 ? '' : 's'} ago. Tell your manager when you have renewed it.`
      else if (days === 0) subtitle = 'Renew today — tell your manager when complete.'
      else subtitle = `${days} day${days === 1 ? '' : 's'} remaining. Tell your manager when you have renewed it.`
      return { id: row.id, title: `${row.title}: ${row.qualificationName}`, text: subtitle, day: row.dayKey }
    })
}

test('P791: the same rows and words as the iPhone; only the order on one day is new', () => {
  let rows = 0
  let reordered = 0
  for (let i = 0; i < 20_000; i++) {
    const input = {
      referenceIso: new Date(Date.UTC(2026, next(12), 1 + next(28), next(24))).toISOString(),
      timeZone: pick(['Europe/London', 'America/New_York', 'Pacific/Auckland']),
      operatives: ['op-1', 'op-2'].slice(next(2)).map((id) => ({
        id, isActive: next(5) > 0, name: 'Olly', email: 'olly@example.com',
        expiries: Array.from({ length: next(5) }, (_, index) => ({ qualificationId: `Q-${index}`, name: pick(['CSCS card', 'IPAF', 'PASMA', '']), expiryIso: '' })),
      })),
    }
    for (const operative of input.operatives)
      for (const expiry of operative.expiries) expiry.expiryIso = new Date(Date.parse(input.referenceIso) + (next(12) * 7 - 35) * 86_400_000).toISOString()
    const phone = iPhoneBanners(input)
    const now = ownQualificationReminders(input)
    const days = new Map(phone.map((row) => [row.id, row.day]))
    assert.deepEqual(now.map((row) => days.get(row.id)), phone.map((row) => row.day))
    const strip = phone.map(({ id, title, text }) => ({ id, title, text }))
    const byId = (list: typeof now) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1))
    assert.deepEqual(byId(now), byId(strip))
    rows += now.length
    if (JSON.stringify(now) !== JSON.stringify(strip)) reordered++
  }
  assert.ok(rows > 10_000 && reordered > 100, `${rows} rows, ${reordered} in another order`)
})

type Lists = { locations: Array<{ id: string; kind: 'project' | 'smallWorks' }>; creators: Array<{ value: string }>; personKeys: Record<string, string> }

/** The website, `TaskList.tsx` before 1.179.0. */
function websitePruned(loaded: boolean, filters: Required<TaskFilters>, { locations, creators }: Lists) {
  if (!loaded) return filters
  const locationKnown = (value: string, kind: 'project' | 'smallWorks') => !value || locations.some((row) => row.kind === kind && row.id === value)
  const creatorKnown = !filters.creatorKey || creators.some((row) => row.value === filters.creatorKey)
  const kept = {
    ...filters,
    projectId: locationKnown(filters.projectId, 'project') ? filters.projectId : '',
    smallWorksId: locationKnown(filters.smallWorksId, 'smallWorks') ? filters.smallWorksId : '',
    creatorKey: creatorKnown ? filters.creatorKey : '',
  }
  const same = kept.projectId === filters.projectId && kept.smallWorksId === filters.smallWorksId && kept.creatorKey === filters.creatorKey
  return same ? filters : kept
}

/** The iPhone, `TaskViewingRulebook.pruned`, asked only once everything has loaded. */
function iPhonePruned(loaded: boolean, filters: Required<TaskFilters>, { locations, creators, personKeys }: Lists) {
  if (!loaded) return filters
  const kept = { ...filters }
  const ids = (kind: string) => new Set(locations.filter((row) => row.kind === kind).map((row) => row.id.toLowerCase()))
  if (kept.projectId !== '' && !ids('project').has(kept.projectId.toLowerCase())) kept.projectId = ''
  if (kept.smallWorksId !== '' && !ids('smallWorks').has(kept.smallWorksId.toLowerCase())) kept.smallWorksId = ''
  if (kept.creatorKey !== '' && !creators.some((row) => row.value === kept.creatorKey)) kept.creatorKey = ''
  const keys = new Set(Object.values(personKeys))
  if (kept.assigneeKey !== '' && !keys.has(kept.assigneeKey) && !kept.assigneeKey.startsWith('id:')) kept.assigneeKey = ''
  return kept
}

test('P154: the website’s answer without the person keys, the iPhone’s with them', () => {
  const jobs = ['JOB-1', 'JOB-2', 'SW-1', 'SW-2']
  const keys = ['account:u-pat', 'account:u-olly', 'email:al@example.com', 'name:al reed', 'id:op-gone']
  let dropped = 0
  let apart = 0
  for (let i = 0; i < 100_000; i++) {
    const loaded = next(4) > 0
    const lists: Lists = {
      locations: some(jobs).map((id) => ({ id, kind: id.startsWith('SW') === (next(9) > 0) ? 'smallWorks' : 'project' })),
      creators: some(keys).map((value) => ({ value })),
      personKeys: Object.fromEntries(some(keys).map((value, index) => [`row-${index}`, value])),
    }
    const filters = parseTaskFilters({
      projectId: pick(['', ...jobs]), smallWorksId: pick(['', ...jobs]), creatorKey: pick(['', ...keys]), assigneeKey: pick(['', ...keys]),
      priority: pick(['', 'High', 'Low']), due: pick(['', 'overdue', 'none']),
    })
    const { personKeys, ...without } = { loaded, ...lists }
    const website = websitePruned(loaded, filters, lists)
    const now = pruneTaskFilters(filters, without)
    assert.deepEqual(now, website)
    // The website saves again only when it is another object.
    assert.equal(now === filters, website === filters)
    const phone = iPhonePruned(loaded, filters, lists)
    assert.deepEqual(pruneTaskFilters(filters, { ...without, personKeys }), phone)
    if (now !== filters) dropped++
    if (JSON.stringify(website) !== JSON.stringify(phone)) apart++
  }
  assert.ok(dropped > 10_000 && apart > 1_000, `${dropped} dropped, ${apart} where the two differ`)
})

test('P154: only what is gone goes', () => {
  const lists = { loaded: true, locations: LOCATIONS, creators: CREATORS, personKeys: PERSON_KEYS }
  assert.equal(pruneTaskFilters(REMEMBERED, lists), REMEMBERED)
  const nothing = { loaded: true, locations: null, creators: null }
  assert.deepEqual(pruneTaskFilters(REMEMBERED, nothing), { ...TASK_NO_FILTERS, assigneeKey: REMEMBERED.assigneeKey, priority: 'High', due: 'week' })
  assert.deepEqual(pruneTaskFilters(REMEMBERED, { ...nothing, personKeys: {} }), { ...TASK_NO_FILTERS, priority: 'High', due: 'week' })
  for (const loaded of [false, undefined, null]) assert.equal(pruneTaskFilters(REMEMBERED, { ...nothing, personKeys: {}, loaded: loaded as never }), REMEMBERED)
  // §34: job ids without letter case, as `filterTasks` reads them.
  assert.equal(pruneTaskFilters({ ...TASK_NO_FILTERS, projectId: 'job-1' }, lists).projectId, 'job-1')
})

test('P793: "file" is named only when both attached one, last, and nothing else changes', () => {
  for (const [name, input, named] of FILES_ATTACHED) {
    const { pickedFileName, pickedFileURL, ...before } = input
    const now = deadlineFormOverNewer(input)
    const without = deadlineFormOverNewer(before)
    assert.deepEqual(now.form, without.form, name)
    assert.deepEqual(now.both, named ? [...without.both, 'file'] : without.both, name)
    if (!named) assert.equal(now.message, without.message, name)
    for (const none of [null, '', '  ']) assert.deepEqual(deadlineFormOverNewer({ ...before, pickedFileName: none }), without, `${name}, no file picked`)
    assert.equal(without.both.includes('file'), false, `${name}: without the new input as before`)
    assert.ok(pickedFileName !== undefined || !named)
    if (pickedFileURL) assert.deepEqual(deadlineFormOverNewer({ ...before, pickedFileURL }), without, `${name}, no name given`)
  }
  assert.match(deadlineFormOverNewer(FILES_ATTACHED[0][1]).message, / You both changed: file\. Yours is shown, and saving again replaces theirs\. Check it, then save again\.$/)
})

test('P793: random files: named when one is picked and theirs is not the one that was there', () => {
  const files = [{ fileName: null, fileURL: null }, { fileName: 'a.pdf', fileURL: 'x/a.pdf' }, { fileName: 'a.pdf', fileURL: 'x/a-2.pdf' }, { fileName: 'b.pdf', fileURL: 'x/b.pdf' }]
  let named = 0
  for (let i = 0; i < 20_000; i++) {
    const [was, now] = [pick(files), pick(files)]
    const opened = deadlineSample({ ...was, detail: pick([null, 'Risers']) })
    const newer = { ...opened, ...now, title: pick(['First fix', 'Theirs']) }
    const typed = { ...deadlineFormValues(opened, { nowMs: 0 }), title: pick(['First fix', 'Mine']) }
    const pickedFileName = pick([null, 'a.pdf', 'mine.pdf'])
    const pickedFileURL = pick([null, 'x/a-2.pdf', 'x/mine.pdf'])
    const answer = deadlineFormOverNewer({ opened, typed, newer, pickedFileName, pickedFileURL })
    const expected = pickedFileName !== null && now.fileURL !== null && now.fileURL !== was.fileURL && now.fileURL !== pickedFileURL
    assert.equal(answer.both.includes('file'), expected)
    assert.deepEqual({ ...answer, both: answer.both.filter((field) => field !== 'file'), message: '' }, { ...deadlineFormOverNewer({ opened, typed, newer }), message: '' })
    if (expected) named++
  }
  assert.ok(named > 1_000)
})

test('the contract cases are plain JSON', () => {
  for (const sample of ownReminderAndFilterCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
})
