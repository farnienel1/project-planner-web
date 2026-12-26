import assert from 'node:assert/strict'
import test from 'node:test'
import {
  OPERATIVE_ROWS_NOT_LOADED_MESSAGE,
  QUALIFICATION_NAME_TAKEN_MESSAGE,
  QUALIFICATION_ROW_NOT_LINKED_MESSAGE,
  materialBrandStored,
  materialCatalogueCounts,
  materialDraftSend,
  qualificationLibraryWrite,
  qualificationNameCheck,
  qualificationRowCreateDocument,
  operativeRowDuplicateOf,
  qualificationRowPlan,
  QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE,
  timesheetLinkedOperative,
} from './index'

const library = [{ id: 'Q1', name: 'CSCS' }, { id: 'Q2', name: 'First aid' }]

test('P673 qualificationNameCheck answers as the website’s own two checks did', () => {
  // The website's code before the rule moved here.
  const oldTaken = (name: string, existing: typeof library, ignoreId?: string) => {
    const needle = name.trim().toLowerCase()
    return existing.some((row) => row.id !== ignoreId && row.name.trim().toLowerCase() === needle)
  }
  const oldCanSave = (name: string, original: string) => Boolean(name.trim()) && name.trim() !== original.trim()
  for (const name of ['', '  ', 'CSCS', ' cscs ', 'Cscs', 'First aid', 'FIRST AID', 'SMSTS', 'First  aid', 'É', 'é']) {
    const add = qualificationNameCheck({ name, library })
    assert.equal(add.message !== null, oldTaken(name, library), `add ${name}`)
    assert.equal(add.canSave, Boolean(name.trim()), `add ${name}`)
    for (const row of library) {
      const rename = qualificationNameCheck({ name, library, renamingId: row.id })
      assert.equal(rename.message !== null, oldTaken(name, library, row.id), `rename ${row.name} to ${name}`)
      assert.equal(rename.canSave, oldCanSave(name, row.name), `rename ${row.name} to ${name}`)
    }
  }
  assert.equal(qualificationNameCheck({ name: 'cscs', library }).message, QUALIFICATION_NAME_TAKEN_MESSAGE)
  assert.deepEqual(qualificationNameCheck({ name: 'SMSTS', library: null }), { canSave: true, message: null })
})

test('P673 qualificationLibraryWrite: a rename keeps the entry, a new one has only the four fields, a gap is refused', () => {
  const write = qualificationLibraryWrite({ documentId: 'EL-1', name: ' ECS ', stored: { code: 'EL-1', level: 0, notes: ' ', createdAtMs: 0, endDateMs: 5 }, nowMs: 9 })
  assert.deepEqual(write.ok && [write.set, write.timestampFields], [
    { name: 'ECS', hasEndDate: false, createdAt: 0, updatedAt: 9, endDate: 5, code: 'EL-1', level: 0 },
    ['createdAt', 'updatedAt', 'endDate'],
  ])
  const added = qualificationLibraryWrite({ documentId: 'N', name: 'SMSTS', stored: null, nowMs: 9 })
  assert.deepEqual(added.ok && added.set, { name: 'SMSTS', hasEndDate: false, createdAt: 9, updatedAt: 9 })
  assert.deepEqual(qualificationLibraryWrite({ documentId: '', name: ' ', nowMs: Number.NaN }), { ok: false, errors: ['missing_id', 'missing_name', 'missing_now'] })
})

test('P674 qualificationRowPlan: their own row, never one with only their name; else a new one under their users id', () => {
  const operatives = [{ id: 'OP-1', email: 'ann@x.test', firstName: 'Cal', lastName: 'Cole' }]
  const plan = (person: { id: string; email?: string } | null, extra = {}) => qualificationRowPlan({ person, viewerLevel: 'admin', operatives, listLoaded: true, ...extra })
  assert.deepEqual(plan({ id: 'u-ann', email: 'ANN@x.test' }), { decision: 'existing', rowId: 'OP-1', viewerMayCreate: true, message: null })
  assert.equal(plan({ id: 'OP-1', email: 'new@x.test' }).rowId, 'OP-1')
  assert.deepEqual(plan({ id: 'u-cal', email: 'cal@x.test' }), { decision: 'create', rowId: 'u-cal', viewerMayCreate: true, message: null })
  assert.equal(plan({ id: 'u-cal', email: 'cal@x.test' }, { viewerLevel: 'manager' }).viewerMayCreate, true)
  for (const viewerLevel of ['operative', null]) assert.equal(plan({ id: 'u-cal', email: 'cal@x.test' }, { viewerLevel }).viewerMayCreate, false)
  assert.equal(plan({ id: 'u-cal', email: 'cal@x.test' }, { listLoaded: false }).message, OPERATIVE_ROWS_NOT_LOADED_MESSAGE)
  for (const person of [{ id: 'u-cal' }, { id: ' ', email: 'cal@x.test' }, null]) {
    assert.equal(plan(person).decision, 'none')
    assert.equal(plan(person).message, QUALIFICATION_ROW_NOT_LINKED_MESSAGE)
  }
  assert.deepEqual(
    qualificationRowCreateDocument({ person: { id: '', email: '' }, organizationId: ' ', privatePay: false, nowMs: Number.NaN }),
    { ok: false, errors: ['missing_id', 'missing_email', 'missing_organization', 'missing_now'] }
  )
})

test('1.184.0 qualificationRowPlan: with nobody else known, every answer is the one before', () => {
  // The rule before 1.184.0: the row on their email, else the one whose id is theirs.
  const ids = ['u-ann', 'OP-1', 'OP-2', 'u-old']
  const emails = ['ann@x.test', ' ANN@x.test', 'old@x.test', '']
  for (const first of ids) for (const second of ids) for (const a of emails) for (const b of emails) for (const email of ['ann@x.test', '']) {
    if (first === second) continue
    const operatives = [{ id: first, email: a, isActive: false }, { id: second, email: b, qualifications: [{ id: 'q' }] }]
    const person = { id: 'u-ann', email }
    const before = timesheetLinkedOperative(person, operatives) ?? operatives.find((row) => row.id === person.id)
    const now = qualificationRowPlan({ person, viewerLevel: 'admin', operatives, listLoaded: true })
    assert.equal(now.rowId, before?.id ?? (email ? 'u-ann' : null), JSON.stringify([operatives, person]))
  }
})

test('1.184.0: a person’s own row by a link or an old login, never one that names a colleague', () => {
  const users = [
    { id: 'u-ann', email: 'shared@x.test', firstName: 'Ann', surname: 'Lee', formerUserIds: ['inv-ann'] },
    { id: 'u-sam', email: 'shared@x.test', firstName: 'Sam', surname: 'Reed', formerUserIds: ['inv-sam'] },
  ]
  const rowFor = (id: string, operatives: Array<Record<string, unknown> & { id: string }>, list: object[] = users) => {
    const plan = qualificationRowPlan({ person: { id, email: 'shared@x.test' }, viewerLevel: 'admin', operatives, users: list as never, listLoaded: true })
    return plan.decision === 'existing' ? plan.rowId : plan.message ?? plan.decision
  }
  // Each finds their own, by any of the three links or the row's own id, in any letter case.
  for (const link of ['linkedUserId', 'userId', 'uid']) {
    const rows = [{ id: 'OP-1', email: 'shared@x.test', [link]: 'U-SAM' }, { id: 'OP-2', email: 'shared@x.test', [link]: 'INV-ANN' }]
    assert.deepEqual([rowFor('u-ann', rows), rowFor('u-sam', rows)], ['OP-2', 'OP-1'], link)
  }
  const sams = [{ id: 'u-sam', email: 'shared@x.test' }]
  assert.deepEqual([rowFor('u-sam', sams), rowFor('u-ann', sams)], ['u-sam', QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE])
  // Nobody to tell apart: a row with no link, an account that was deleted, a second account of the same person, an old
  // invitation with no name on it. The row on the email stays theirs.
  const linked = [{ id: 'OP-1', email: 'shared@x.test', linkedUserId: 'u-x' }]
  assert.equal(rowFor('u-ann', [{ id: 'OP-1', email: 'shared@x.test' }]), 'OP-1')
  for (const other of [
    { id: 'u-x', email: '', firstName: 'Deleted', surname: 'user' },
    { id: 'u-x', email: 'shared@x.test', firstName: 'ANN', surname: ' Lee ' },
    { id: 'u-x', email: 'shared@x.test' },
    { id: 'u-x', email: 'shared@x.test', firstName: 'Anne', surname: 'Lee', passwordSet: true, isActive: false },
    { id: 'u-x', email: 'shared@x.test', firstName: 'Anne', surname: 'Lee', passwordSet: false, isActive: true },
  ]) assert.equal(rowFor('u-ann', linked, [users[0], other]), 'OP-1', JSON.stringify(other))
  assert.equal(rowFor('u-ann', linked, [users[0], { id: 'u-x', email: 'x@x.test' }]), QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE)
  // Several rows under old logins: the one in use, then the one that holds the most.
  const old = [
    { id: 'inv-ann', email: 'a@x.test', isActive: false, qualifications: [{ id: 'q1', name: 'CSCS' }] },
    { id: 'OP-9', email: 'b@x.test', linkedUserId: 'u-ann' },
    { id: 'OP-8', email: 'c@x.test', linkedUserId: 'inv-ann', qualifications: [{ id: 'q1', name: 'CSCS' }] },
    { id: 'OP-7', email: 'd@x.test', linkedUserId: 'u-ann', firstName: 'Placeholder' },
  ]
  assert.equal(rowFor('u-ann', old), 'OP-8')
  assert.equal(rowFor('u-ann', old.filter((row) => row.id === 'OP-7')), 'create')
  // The email of an old login: theirs without a name or with one of theirs, never with somebody else's.
  const before = [{ ...users[0] }, { id: 'inv-ann', email: 'office@x.test', firstName: 'Anne', surname: 'Lee', isActive: false }]
  for (const [names, answer] of [[{}, 'OP-1'], [{ firstName: 'Ann', lastName: 'Lee' }, 'OP-1'], [{ firstName: 'ANNE', lastName: 'Lee' }, 'OP-1'], [{ firstName: 'Bob', lastName: 'Cole' }, 'create']] as const)
    assert.equal(rowFor('u-ann', [{ id: 'OP-1', email: 'office@x.test', ...names }], before), answer, JSON.stringify(names))
})

test('1.184.0 operativeRowDuplicateOf: what the plan opens is refused as a second row; a stored row keeps its old check', () => {
  const doc = ({ id, ...data }: Record<string, unknown> & { id: string }) => ({ id, data: { organizationId: 'org-1', passwordSet: true, ...data } })
  const users = [doc({ id: 'u-ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Lee', formerUserIds: ['inv-ann'] })]
  const rows = [doc({ id: 'inv-ann', email: 'old@x.test' })]
  const check = (draft: { id?: string; email: string }, more: object = {}) =>
    operativeRowDuplicateOf({ organizationId: 'org-1', operatives: rows, users, matchUsersByEmail: true, draft, ...more } as never)
  const found = { existingRowId: 'inv-ann', reason: 'account', accountId: 'u-ann' }
  assert.deepEqual(check({ id: 'u-ann', email: 'ann@x.test' }), found)
  assert.deepEqual(check({ id: 'new-row', email: 'ANN@x.test' }), found, 'added by hand with their email')
  // Of somebody whose own company is another one, too: their row here is theirs.
  assert.deepEqual(check({ id: 'u-ann', email: 'ann@x.test' }, { users: [{ ...users[0], data: { ...users[0].data, organizationId: 'org-2' } }] }), found)
  // An edit of a stored row is checked as before 1.184.0.
  assert.equal(check({ id: 'OP-5', email: 'ann@x.test' }, { operatives: [...rows, doc({ id: 'OP-5', email: 'five@x.test' })] }), null)
  assert.equal(check({ id: 'u-new', email: 'new@x.test' }), null)
})

test('P691 materialCatalogueCounts: the website’s figures on a computer in the company’s own time zone, a brand once whatever its capitals', () => {
  // The website's code before the rule moved here (this test runs with the computer in the company's zone), but for the
  // brands: "Hager" and "hager" are one (owner, 26 Dec).
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const now = Date.UTC(2026, 6, 15, 12)
  const brands = ['Hager', 'hager', ' Wago ', 'WAGO', 'custom', 'Custom', '', null]
  const categories = ['Electrical', 'electrical', 'Other', '', null]
  const items = brands.flatMap((brand, b) => categories.map((category, c) => ({ brand, category, createdAtMs: now + (b - 4) * 7 * 3_600_000 + c * 60_000 })))
  for (let size = 0; size <= items.length; size += 5) {
    const rows = items.slice(0, size)
    const at = new Date(now)
    assert.deepEqual(materialCatalogueCounts(rows, { nowMs: now, timeZone: zone }), {
      brands: new Set(rows.map((item) => materialBrandStored(item.brand).toLowerCase()).filter(Boolean)).size,
      categories: new Set(rows.map((item) => item.category || 'Other')).size,
      addedToday: rows.filter((item) => {
        const d = new Date(item.createdAtMs)
        return d.getFullYear() === at.getFullYear() && d.getMonth() === at.getMonth() && d.getDate() === at.getDate()
      }).length,
    })
  }
})

test('P691 "Added today" is the company’s day, not the device’s', () => {
  const items = [{ createdAtMs: Date.UTC(2026, 6, 14, 23, 30) }, { createdAtMs: null }]
  const added = (timeZone: string) => materialCatalogueCounts(items, { nowMs: Date.UTC(2026, 6, 15, 8), timeZone }).addedToday
  assert.equal(added('Europe/London'), 1, '00:30 on 15 July in London')
  assert.equal(added('America/New_York'), 0, '19:30 on 14 July in New York')
  assert.equal(materialCatalogueCounts(['Hager', 'hager', ' WAGO', 'Wago'].map((brand) => ({ brand })), { nowMs: 0, timeZone: 'Europe/London' }).brands, 2)
  assert.deepEqual(materialCatalogueCounts(null, { nowMs: 0, timeZone: 'Europe/London' }), { brands: 0, categories: 0, addedToday: 0 })
})

test('P692 materialDraftSend: shown while any day has a draft, and opens the nearest day with one, only its drafts ticked', () => {
  const lines = [{ id: 'A', dayKey: '2026-12-14', status: 'ordered' }, { id: 'B', dayKey: '2026-12-14', status: 'draft' }, { id: 'C', dayKey: '2026-12-16', status: 'draft' }]
  const opens = (selectedDayKey: string | null, rows: typeof lines = lines) => materialDraftSend({ lines: rows, selectedDayKey })
  assert.deepEqual(opens('2026-12-14'), { show: true, dayKey: '2026-12-14', lineIds: ['B'] })
  assert.deepEqual(opens('2026-12-15'), { show: true, dayKey: '2026-12-14', lineIds: ['B'] }, 'the earlier of two as near')
  assert.deepEqual(opens('2027-01-20'), { show: true, dayKey: '2026-12-16', lineIds: ['C'] })
  for (const none of [null, '', 'soon']) assert.deepEqual(opens(none), { show: true, dayKey: '2026-12-14', lineIds: ['B'] }, 'no day chosen: the first')
  // An ordered line on the day on screen does not hold it there.
  assert.deepEqual(opens('2026-12-14', [lines[0], lines[2]]), { show: true, dayKey: '2026-12-16', lineIds: ['C'] })
  assert.deepEqual(opens('2026-12-14', [lines[0]]), { show: false, dayKey: '2026-12-14', lineIds: [] })
  assert.deepEqual(materialDraftSend({ lines: [{ id: 'D', status: 'draft' }], selectedDayKey: '2026-12-14' }), { show: true, dayKey: '2026-12-14', lineIds: [] })
  for (const status of ['draft', 'sentForQuote', 'ordered']) {
    // The website's code before the rule moved here.
    assert.equal(materialDraftSend({ lines: [{ id: 'A', status }], selectedDayKey: '' }).show, status.toLowerCase().includes('draft'), status)
  }
  assert.deepEqual(materialDraftSend({ lines: null, selectedDayKey: null }), { show: false, dayKey: '', lineIds: [] })
})
