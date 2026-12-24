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
  qualificationRowPlan,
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

test('P691 materialCatalogueCounts: the website’s figures on a computer in the company’s own time zone', () => {
  // The website's code before the rule moved here (this test runs with the computer in the company's zone).
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const now = Date.UTC(2026, 6, 15, 12)
  const brands = ['Hager', 'hager', ' Wago ', 'WAGO', 'custom', 'Custom', '', null]
  const categories = ['Electrical', 'electrical', 'Other', '', null]
  const items = brands.flatMap((brand, b) => categories.map((category, c) => ({ brand, category, createdAtMs: now + (b - 4) * 7 * 3_600_000 + c * 60_000 })))
  for (let size = 0; size <= items.length; size += 5) {
    const rows = items.slice(0, size)
    const at = new Date(now)
    assert.deepEqual(materialCatalogueCounts(rows, { nowMs: now, timeZone: zone }), {
      brands: new Set(rows.map((item) => materialBrandStored(item.brand)).filter(Boolean)).size,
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
  assert.deepEqual(materialCatalogueCounts(null, { nowMs: 0, timeZone: 'Europe/London' }), { brands: 0, categories: 0, addedToday: 0 })
})

test('P692 materialDraftSend: shown while any day has a draft, and opens the day on screen whole, as the website and the iPhone do', () => {
  const lines = [{ id: 'A', dayKey: '2026-12-14', status: 'ordered' }, { id: 'B', dayKey: '2026-12-14', status: 'draft' }, { id: 'C', dayKey: '2026-12-16', status: 'draft' }]
  assert.deepEqual(materialDraftSend({ lines, selectedDayKey: '2026-12-14' }), { show: true, dayKey: '2026-12-14', lineIds: ['A', 'B'] })
  assert.deepEqual(materialDraftSend({ lines, selectedDayKey: '2026-12-15' }), { show: true, dayKey: '2026-12-15', lineIds: [] })
  for (const status of ['draft', 'sentForQuote', 'ordered']) {
    // The website's code before the rule moved here.
    assert.equal(materialDraftSend({ lines: [{ id: 'A', status }], selectedDayKey: '' }).show, status.toLowerCase().includes('draft'), status)
  }
  assert.deepEqual(materialDraftSend({ lines: null, selectedDayKey: null }), { show: false, dayKey: '', lineIds: [] })
})
