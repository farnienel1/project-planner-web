import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  VARIATION_RENUMBER_STALE_MESSAGE,
  canRenumberVariations,
  canSeeVariationCosts,
  parseVariationDocument,
  parseVariationMaterialQuantity,
  variationCustomLineError,
  variationDateText,
  variationEditFields,
  variationEvidenceAddWriteFields,
  variationExportFileName,
  variationExportRows,
  variationIsPinned,
  variationLabourCrew,
  variationLabourLineFields,
  variationListTotals,
  variationMaterialLineFields,
  variationMaterialQuantity,
  variationMaterialQuantityError,
  variationRenumberConflict,
  variationRenumberMissingRefusal,
  variationRenumberPlan,
  variationEvidenceKeys,
  variationLineTotal,
  variationLogEntryFields,
  variationSaveRow,
  VARIATION_ORDER_LOCKED_MESSAGE,
  VARIATION_PINNED_MESSAGE,
  variationSubcontractorLineError,
  variationTotals,
  variationWriteFields,
  variationTrackerWriteFields,
  parseVariationTrackerDocument,
} from './index'

test('labour keeps the crew: 2 × 4h is stored with hours 8 and read back as 2 × 4', () => {
  const row = variationLabourLineFields({ id: 'l1', trade: 'Electrician', operatives: 2, hoursEach: 4 })
  assert.deepEqual(row, { id: 'l1', trade: 'Electrician', hours: 8, operatives: 2, hoursEach: 4 })
  assert.deepEqual(variationLabourCrew(row), { hours: 8, operatives: 2, hoursEach: 4 })
  // An older build kept only hours, or changed hours without the crew: one operative × hours.
  assert.deepEqual(variationLabourCrew({ hours: 8 }), { hours: 8, operatives: 1, hoursEach: 8 })
  assert.deepEqual(variationLabourCrew({ hours: 10, operatives: 2, hoursEach: 4 }), { hours: 10, operatives: 1, hoursEach: 10 })
})

test('material quantity is a number with a unit; legacy text still reads', () => {
  const row = variationMaterialLineFields({ id: 'm1', name: 'Flex', quantity: '100', unit: 'm' })
  assert.deepEqual(row, { id: 'm1', name: 'Flex', quantity: '100m', quantityValue: 100, unit: 'm' })
  assert.deepEqual(variationMaterialQuantity(row), { quantity: '100m', quantityValue: 100, unit: 'm' })
  // Older builds: text only.
  assert.deepEqual(variationMaterialQuantity({ quantity: '100m' }), { quantity: '100m', quantityValue: 100, unit: 'm' })
  assert.deepEqual(variationMaterialQuantity({ quantity: '2,5 kg' }), { quantity: '2,5 kg', quantityValue: 2.5, unit: 'kg' })
  assert.deepEqual(variationMaterialQuantity({ quantity: 4 }), { quantity: '4', quantityValue: 4, unit: 'no' })
  // Not a quantity: kept as stored, no number.
  assert.deepEqual(variationMaterialQuantity({ quantity: '1-' }), { quantity: '1-', quantityValue: null, unit: '' })
  // An older build rewrote the text: the text wins over a stale number.
  assert.deepEqual(variationMaterialQuantity({ quantity: '50m', quantityValue: 100, unit: 'm' }), { quantity: '50m', quantityValue: 50, unit: 'm' })
  assert.equal(parseVariationMaterialQuantity('abc'), null)
  assert.equal(variationMaterialQuantityError('1-'), 'Enter the quantity as a number of at least 0.001.')
  assert.equal(variationMaterialQuantityError('0'), 'Enter the quantity as a number of at least 0.001.')
  assert.equal(variationMaterialQuantityError('0.0004'), 'Enter the quantity as a number of at least 0.001.')
  assert.equal(variationMaterialQuantityError('2.5'), null)
  // Three decimals are kept (0.001 never rounds to 0).
  assert.deepEqual(variationMaterialLineFields({ id: 'm', name: 'Wire', quantity: '0.001', unit: 'kg' }), { id: 'm', name: 'Wire', quantity: '0.001kg', quantityValue: 0.001, unit: 'kg' })
  assert.equal(variationMaterialLineFields({ id: 'm', name: 'Wire', quantity: '1.2345', unit: 'm' }).quantityValue, 1.235)
})

const stored = {
  voNumber: 'VO-002',
  heading: 'Extra sockets',
  description: 'Client asked for four more',
  status: 'open',
  createdByName: 'Sam Smith',
  createdAt: Date.UTC(2026, 10, 14, 23, 30),
  labour: [{ id: 'l1', trade: 'Electrician', hours: 8, operatives: 2, hoursEach: 4 }],
  materials: [{ id: 'm1', name: 'Socket', quantity: '4' }, { name: 'Odd', quantity: '1-' }],
  customLines: [{ id: 'c1', name: 'Skip hire', description: '6 yard', quantity: 2, cost: 150.5 }],
  subcontractorLines: [{ name: 'Acme Scaffolding', quoteNumber: 'Q-77', quantity: 1, cost: 1200 }],
  evidence: [{ id: 'e1', storagePath: 'organizations/o/healthSafety/p/variations/u_1.jpg', downloadURL: 'https://x' }, { id: 'e2', fileName: 'gone' }],
  numberHistory: [{ from: 'VO-005', to: 'VO-002' }],
}

test('reader: new line lists, crew and quantity; derived ids are stable', () => {
  const doc = parseVariationDocument('v1', stored)!
  assert.equal(doc.customLines.length, 1)
  assert.equal(doc.customLines[0].lineTotal, 301)
  assert.equal(doc.subcontractorLines[0].quoteNumber, 'Q-77')
  assert.equal(doc.subcontractorLines[0].idStored, false)
  assert.equal(doc.subcontractorLines[0].id, parseVariationDocument('v1', stored)!.subcontractorLines[0].id)
  assert.equal(doc.labour[0].operatives, 2)
  assert.equal(doc.materials[1].quantityValue, null)
  assert.equal(doc.materials[1].quantity, '1-')
  // A document from an older build has no new lists.
  const old = parseVariationDocument('v2', { voNumber: 'VO-001', labour: [{ trade: 'X', hours: 3 }] })!
  assert.deepEqual(old.customLines, [])
  assert.deepEqual(old.subcontractorLines, [])
})

test('totals: hours, counts, costs and the reader evidence count', () => {
  const t = variationTotals(parseVariationDocument('v1', stored)!)
  assert.deepEqual(t, {
    labourHours: 8,
    materialsCount: 2,
    customCount: 1,
    subcontractorCount: 1,
    customTotal: 301,
    subcontractorTotal: 1200,
    costTotal: 1501,
    evidenceCount: 1,
  })
  const list = variationListTotals([parseVariationDocument('v1', stored)!, { ...parseVariationDocument('v3', stored)!, isDeleted: true }])
  assert.equal(list.count, 1)
  assert.equal(list.costTotal, 1501)
})

test('a partial update leaves the new lists alone unless they changed, and writes them whole', () => {
  const next = { ...stored, heading: 'New heading' }
  const write = variationWriteFields(stored, next)
  assert.deepEqual(Object.keys(write.set), ['heading'])
  // An older build that does not know the new lists never removes them.
  const older = { voNumber: 'VO-002', heading: 'Older' }
  assert.equal('customLines' in variationWriteFields(stored, older).set, false)
  assert.deepEqual(variationWriteFields(stored, older).remove, [])
  const added = variationWriteFields(stored, { ...stored, customLines: [...stored.customLines, { id: 'c2', name: 'Paint', quantity: 1, cost: 20 }] })
  assert.deepEqual(Object.keys(added.set), ['customLines'])
})

test('1.198.0: a changed line list is laid over the stored one; its totals follow it', () => {
  const line = (id: string, trade: string, hours: number, extra: object = {}) => ({ id, trade, hours, ...extra })
  const opened = {
    ...stored,
    labour: [line('L1', 'Electrician', 8, { operatives: 2, hoursEach: 4 }), line('L2', 'Plumber', 3), line('L3', 'Labourer', 1)],
    materials: [{ id: 'M1', name: 'Cable', quantity: '100m' }],
    customLines: [{ id: 'C1', name: 'Skip', description: '', quantity: 1, cost: 200 }],
    subcontractorLines: [],
  }
  // Since then somebody else added L4, C2 and S1, changed L2 and took L3 off; a field no app knows stays on its line.
  const now = {
    ...opened,
    heading: 'Theirs',
    labour: [{ ...opened.labour[0], note: 'kept' }, line('L2', 'Plumber', 5), line('L4', 'Roofer', 6)],
    customLines: [...opened.customLines, { id: 'C2', name: 'Scaffold', description: '', quantity: 1, cost: 90 }],
    subcontractorLines: [{ id: 'S1', name: 'Lifts Ltd', quantity: 1, cost: 40 }],
  }
  const mine = {
    ...opened,
    // L1 changed (typed without a crew), L5 added, L2 and L3 left alone.
    labour: [line('l1', 'Electrician', 9), opened.labour[1], opened.labour[2], line('L5', 'Painter', 7)],
    customLines: [],
  }
  const write = variationWriteFields(opened, mine, now)
  assert.deepEqual(write.set, {
    labour: [{ id: 'L1', trade: 'Electrician', hours: 9, note: 'kept' }, line('L2', 'Plumber', 5), line('L4', 'Roofer', 6), line('L5', 'Painter', 7)],
    totalLabourHours: 27,
    customLines: [now.customLines[1]],
  })
  // A line both changed is the last one's, that line only.
  const both = variationWriteFields(opened, { ...opened, labour: [opened.labour[0], line('L2', 'Plumber', 4), opened.labour[2]] }, now)
  assert.deepEqual(both.set.labour, [now.labour[0], line('L2', 'Plumber', 4), now.labour[2]])
  assert.equal(both.set.totalLabourHours, 18)
  // Without the stored variation the answer is as it always was.
  assert.deepEqual(variationWriteFields(opened, mine).set.labour, mine.labour)
})

test('1.198.0: lines stored without an id are known by their place, and keep that id once written', () => {
  const old = { ...stored, labour: [{ trade: 'Electrician', hours: 8 }, { trade: 'Plumber', hours: 2 }], materials: [{ name: 'Cable', quantity: '1' }], customLines: [], subcontractorLines: [] }
  const opened = variationSaveRow('V1', old, { nowMs: 1 })!
  const ids = opened.labour.map((row) => row.id)
  // The first line taken off here; a third added elsewhere, still without an id.
  const now = { ...old, labour: [...old.labour, { trade: 'Roofer', hours: 5 }] }
  const write = variationEditFields(opened, { ...opened, labour: [opened.labour[1]] }, now)
  const lines = write.set.labour as Array<Record<string, unknown>>
  assert.deepEqual(lines.map((row) => [row.trade, row.hours]), [['Plumber', 2], ['Roofer', 5]])
  assert.equal(lines[0].id, ids[1])
  assert.equal(lines[1].id, variationSaveRow('V1', now, { nowMs: 1 })!.labour[2].id)
  assert.equal(write.set.totalLabourHours, 7)
  assert.equal('materials' in write.set, false)
  // The log entry says the same.
  assert.deepEqual(variationLogEntryFields(opened, { ...opened, labour: [opened.labour[1]] }, now).fields, { id: 'V1', ...write.set })
})

test('custom and subcontractor line checks', () => {
  assert.equal(variationCustomLineError({ name: '', quantity: 1, cost: 1 }), 'Add a name for this line.')
  assert.equal(variationCustomLineError({ name: 'Skip', quantity: 1, cost: -1 }), 'Enter the cost as a number of 0 or more.')
  assert.equal(variationCustomLineError({ name: 'Skip', quantity: 2, cost: '150.5' }), null)
  assert.equal(variationSubcontractorLineError({ name: '', quantity: 1, cost: 1 }), 'Pick a subcontractor or type its name.')
})

test('costs are for admins and managers only', () => {
  assert.equal(canSeeVariationCosts({ isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: false }), true)
  assert.equal(canSeeVariationCosts({ isAdmin: false, isSuperAdmin: false, isManager: true, isOperativeMode: false }), true)
  assert.equal(canSeeVariationCosts({ isAdmin: false, isSuperAdmin: false, isManager: false, isOperativeMode: true }), false)
})

test('export rows: every variation (no lines too), organisation-zone dates, numbers with units apart', () => {
  const empty = { voNumber: 'VO-001', heading: 'Nothing yet', status: 'submitted', createdAt: Date.UTC(2026, 10, 1, 12) }
  const removed = { voNumber: 'VO-003', heading: 'Gone', isDeleted: true }
  const rows = variationExportRows(
    [parseVariationDocument('v1', stored)!, parseVariationDocument('v0', empty)!, parseVariationDocument('vx', removed)!].map((doc) => ({ ...doc })),
    { timeZone: 'Europe/London', currency: 'GBP' }
  )
  assert.deepEqual(rows.summaryRows.map((row) => row.voNumber), ['VO-001', 'VO-002'])
  assert.equal(rows.summaryRows[0].status, 'Submitted')
  assert.equal(rows.summaryRows[0].labourHours, 0)
  assert.equal(rows.summaryRows[1].raisedOn, '14 Nov 2026')
  assert.equal(rows.summaryRows[1].previousNumbers, 'VO-005')
  assert.equal(rows.summaryRows[1].totalCost, 1501)
  assert.equal(rows.summaryTotals.totalCost, 1501)
  assert.equal(rows.summaryTotals.count, 2)
  const material = rows.lineRows.find((row) => row.type === 'Material' && row.description === 'Socket')!
  assert.equal(material.quantity, 4)
  assert.equal(material.unit, 'no')
  assert.equal(rows.lineRows.find((row) => row.description === 'Odd')!.quantity, '1-')
  const labour = rows.lineRows.find((row) => row.type === 'Labour')!
  assert.deepEqual([labour.quantity, labour.hours], [2, 8])
  const sub = rows.lineRows.find((row) => row.type === 'Subcontractor')!
  assert.deepEqual([sub.quoteNumber, sub.subcontractor, sub.lineTotal], ['Q-77', 'Acme Scaffolding', 1200])
  // Organisation zone: 23:30 UTC on 14 Nov is 15 Nov in Auckland.
  assert.equal(variationDateText(Date.UTC(2026, 10, 14, 23, 30), 'Pacific/Auckland'), '15 Nov 2026')
  const hidden = variationExportRows([parseVariationDocument('v1', stored)!], { includeCost: false })
  assert.equal(hidden.summaryRows[0].totalCost, null)
  assert.equal(hidden.lineRows.find((row) => row.type === 'Custom')!.lineTotal, null)
  assert.equal(variationExportFileName('J 1042/A'), 'J-1042-A-variations.xlsx')
})

test('evidence add keeps stored files, counts duplicates as linked and refuses the 11th file', () => {
  const storedDoc = { evidence: [{ id: 'a', storagePath: 'p/a.jpg', downloadURL: 'u' }] }
  const write = variationEvidenceAddWriteFields(storedDoc, [
    { id: 'b', storagePath: 'p/b.jpg', downloadURL: 'u2' },
    { id: 'a2', storagePath: 'p/a.jpg', downloadURL: 'u' },
  ])
  assert.equal(write.set!.evidenceCount, 2)
  assert.deepEqual(write.added, ['p/b.jpg'])
  assert.deepEqual(write.alreadyLinked, ['p/a.jpg'])
  assert.deepEqual(write.refused, [])
  const full = { evidence: Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, storagePath: `p/${i}` })) }
  const over = variationEvidenceAddWriteFields(full, [{ id: 'y', storagePath: 'p/y' }])
  assert.equal(over.set, null)
  assert.deepEqual(over.refused, ['p/y'])
  assert.equal(variationEvidenceAddWriteFields(storedDoc, []).set, null)
})

test('review HIGH 1: a link that committed but reported an error is linked on the retry — nothing to delete', () => {
  const entries = [{ id: 'n1', storagePath: 'p/n1.jpg', downloadURL: 'u1' }, { id: 'n2', storagePath: 'p/n2.pdf', downloadURL: 'u2' }]
  const first = variationEvidenceAddWriteFields({ evidence: [] }, entries)
  // The first transaction committed; the client saw an error and tried again against the stored list.
  const afterCommit = { evidence: first.set!.evidence }
  const retry = variationEvidenceAddWriteFields(afterCommit, entries)
  assert.equal(retry.set, null)
  assert.deepEqual(retry.added, [])
  assert.deepEqual(retry.alreadyLinked, ['p/n1.jpg', 'p/n2.pdf'])
  assert.deepEqual(retry.refused, [])
  // A fresh read decides which uploaded files are not on the variation (the only ones that may be deleted).
  const onVariation = new Set(variationEvidenceKeys(afterCommit))
  assert.deepEqual(entries.filter((entry) => !onVariation.has(entry.storagePath)), [])
})

test('line totals: one rulebook function for the reader, the totals and the previews', () => {
  assert.equal(variationLineTotal({ quantity: '2,5', cost: '10' }), 25)
  assert.equal(variationLineTotal({ quantity: '', cost: 150.5 }), 150.5)
  assert.equal(variationLineTotal({ quantity: 3, cost: -1 }), 0)
  assert.equal(parseVariationDocument('v1', stored)!.customLines[0].lineTotal, variationLineTotal({ quantity: 2, cost: 150.5 }))
})

test('renumber plan: pinned keep their numbers, open share their own numbers, deleted numbers never handed out by a drag', () => {
  const rows = [
    { id: 'a', voNumber: 'VO-001', status: 'open', sequence: 1 },
    { id: 'b', voNumber: 'VO-002', status: 'submitted', sequence: 2, voNumberLocked: true },
    { id: 'c', voNumber: 'VO-003', status: 'open', sequence: 3 },
    { id: 'd', voNumber: 'VO-004', status: 'open', isDeleted: true, sequence: 4 },
    { id: 'e', voNumber: 'VO-005', status: 'open', sequence: 5 },
  ]
  const plan = variationRenumberPlan({ rows, order: ['e', 'b', 'a', 'c'] })
  assert.deepEqual(
    plan.rows.map((row) => [row.id, row.to, row.pinned, row.sequence]),
    [
      ['e', 'VO-001', false, 1],
      ['b', 'VO-002', true, 2],
      ['a', 'VO-003', false, 3],
      ['c', 'VO-005', false, 4],
    ]
  )
  assert.equal(plan.rows.some((row) => row.to === 'VO-004'), false)
  // Two open rows sharing a number (older web numbering): the duplicate gets a new number above everything issued.
  const dup = variationRenumberPlan({
    rows: [
      { id: 'a', voNumber: 'VO-001', status: 'open' },
      { id: 'b', voNumber: 'VO-001', status: 'open' },
      { id: 'z', voNumber: 'VO-002', status: 'closed', numberHistory: [{ from: 'VO-009', to: 'VO-002' }] },
    ],
    order: ['a', 'b', 'z'],
  })
  assert.deepEqual(dup.rows.map((row) => row.to), ['VO-001', 'VO-010', 'VO-002'])
  // An open row holding the same number as a deleted one never keeps it.
  const clash = variationRenumberPlan({ rows: [{ id: 'a', voNumber: 'VO-003', status: 'open' }, { id: 'x', voNumber: 'VO-003', isDeleted: true }], order: ['a'] })
  assert.equal(clash.rows[0].to, 'VO-004')
  assert.equal(variationIsPinned({ status: 'closed' }), true)
  assert.equal(variationIsPinned({ status: 'open' }), false)
})

test('renumber plan: a pinned row never moves, even when the order asks; a locked order refuses', () => {
  const rows = [
    { id: 'a', voNumber: 'VO-001', status: 'open', sequence: 1 },
    { id: 'b', voNumber: 'VO-002', status: 'submitted', sequence: 2 },
    { id: 'c', voNumber: 'VO-003', status: 'open', sequence: 3 },
  ]
  const moved = variationRenumberPlan({ rows, order: ['b', 'a', 'c'] })
  assert.equal(moved.refused, VARIATION_PINNED_MESSAGE)
  // The plan keeps the pinned row in its own place whatever the order says.
  assert.deepEqual(moved.rows.map((row) => row.id), ['a', 'b', 'c'])
  // Open rows only: the pinned row keeps its place, the open rows fill the others.
  const open = variationRenumberPlan({ rows, order: ['c', 'a'] })
  assert.equal(open.refused, null)
  assert.deepEqual(open.rows.map((row) => [row.id, row.to]), [['c', 'VO-001'], ['b', 'VO-002'], ['a', 'VO-003']])
  assert.equal(variationRenumberPlan({ rows, order: ['c', 'a'], orderLocked: true }).refused, VARIATION_ORDER_LOCKED_MESSAGE)
})

test('review MEDIUM 5: a renumbered row with no variations/{id} document refuses the save', () => {
  const changes = [{ id: 'A', from: 'VO-001' }, { id: 'b', from: 'VO-002' }]
  assert.equal(variationRenumberMissingRefusal(changes, ['a', 'B']), null)
  assert.match(variationRenumberMissingRefusal(changes, ['a'])!, /^VO-002 was saved by an older iPhone/)
})

test('renumber conflict and who renumbers', () => {
  const base = [{ id: 'a', voNumber: 'VO-001', status: 'open', sequence: 1 }]
  assert.equal(variationRenumberConflict(base, [{ ...base[0] }]), false)
  assert.equal(variationRenumberConflict(base, [{ ...base[0], status: 'submitted' }]), true)
  assert.equal(variationRenumberConflict(base, [...base, { id: 'b', voNumber: 'VO-002' }]), true)
  assert.equal(VARIATION_RENUMBER_STALE_MESSAGE, 'Someone else changed the variations — reload')
  const manager = { isAdmin: false, isSuperAdmin: false, isManager: true, isOperativeMode: false }
  assert.equal(canRenumberVariations(manager, { managesJob: true }), true)
  assert.equal(canRenumberVariations(manager, { managesJob: false }), false)
  assert.equal(canRenumberVariations({ isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: false }), true)
  assert.equal(canRenumberVariations({ isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: true }), false)
})

test('the stored order lock is set and cleared on the tracker document', () => {
  const lock = variationTrackerWriteFields({ parentId: 'J', version: 2 }, { kind: 'lockOrder', parentId: 'J', parentType: 'project', actorUid: 'u1', actorName: 'Sam', at: 5 })!
  assert.deepEqual(lock.set, { orderLocked: true, orderLockedByUid: 'u1', orderLockedByName: 'Sam', orderLockedAt: 5 })
  const stored = { parentId: 'J', version: 2, ...lock.set }
  assert.equal(parseVariationTrackerDocument('J', stored).orderLocked, true)
  assert.equal(parseVariationTrackerDocument('J', stored).orderLockedByName, 'Sam')
  const unlock = variationTrackerWriteFields(stored, { kind: 'unlockOrder' })!
  assert.deepEqual(unlock.set, { orderLocked: false })
  assert.deepEqual(unlock.remove.sort(), ['orderLockedAt', 'orderLockedByName', 'orderLockedByUid'])
  assert.equal(parseVariationTrackerDocument('J', {}).orderLocked, false)
})

// Rulebook 1.109.0 §22 (owner decision 7 Dec, job "C646 1 Carnaby Street", which has no VO-001): changing an open
// variation's number may reuse a number that was on a variation sent to the client, after a question; a number a
// live variation holds now is still taken. New variations and drags still never reuse a number.
test('1.109.0 number change: a number sent to the client may be used again after a question; live numbers stay taken', async () => {
  const canonical = await import('./index')
  const {
    variationNumberChangeChoice,
    variationNumberChangeWriteFields,
    variationNumberReuseSentConfirm,
    variationNumberReuseRemovedConfirm,
    variationNumberReuseRenumberedConfirm,
    nextVariationNumber,
    variationNumberTaken,
  } = canonical
  const admin = { isAdmin: true }
  const tracker = { prefix: 'VO-', padding: 3, orderLocked: false }
  const sentHistory = [{ status: 'open' }, { status: 'submitted' }]
  const choose = (rows: Record<string, unknown>[], typed: unknown, variationId = 'x') =>
    variationNumberChangeChoice({ typed, variationId, variations: rows, tracker, role: admin })

  // The owner's case: VO-002 was sent to the client and then removed; VO-003 → VO-002 is allowed, after the sent question.
  const carnaby = [
    { id: 'gone', voNumber: 'VO-002', status: 'submitted', isDeleted: true, voNumberLocked: true, statusHistory: sentHistory, submittedAt: 1_700_000_000_000, sequence: 1 },
    { id: 'x', voNumber: 'VO-003', status: 'open', sequence: 2 },
    { id: 'y', voNumber: 'VO-004', status: 'open', sequence: 3 },
  ]
  const question = 'VO-002 was on a variation sent to the client that has since been removed. The client may already have a VO-002. Use VO-002 again for this variation?'
  assert.equal(variationNumberReuseSentConfirm('VO-002'), question)
  assert.deepEqual(choose(carnaby, '2'), { ok: true, number: 'VO-002', needsConfirm: question })
  assert.deepEqual(choose(carnaby, 'vo-002'), { ok: true, number: 'VO-002', needsConfirm: question })
  // Removed while Open after it had been submitted (reopened, then removed) reads as sent too.
  const reopenedThenRemoved = carnaby.map((row) => (row.id === 'gone' ? { ...row, status: 'open', voNumberLocked: false, submittedAt: null } : row))
  assert.deepEqual(choose(reopenedThenRemoved, '2'), { ok: true, number: 'VO-002', needsConfirm: question })

  // After the change is written, the tracker shows no pending renumber and a drag keeps VO-002 on it (never hands it on).
  const write = variationNumberChangeWriteFields({ stored: carnaby[1], variations: carnaby, tracker, number: 'VO-002', at: 9, byUid: 'u1', platform: 'web' })
  assert.ok(write)
  assert.equal(write!.set.voNumber, 'VO-002')
  const after = carnaby.map((row) => (row.id === 'x' ? { ...row, ...write!.set } : row))
  assert.deepEqual(variationRenumberPlan({ rows: after }).changes.filter((row) => row.changed), [])
  const swapped = variationRenumberPlan({ rows: after, order: ['y', 'x'] })
  assert.deepEqual(swapped.rows.map((row) => [row.id, row.to]), [['y', 'VO-004'], ['x', 'VO-002']])
  // New variations still never get it: the next number is above every number ever issued, and VO-002 is taken for them.
  assert.equal(nextVariationNumber(after, 'VO-', 3), 'VO-005')
  assert.equal(nextVariationNumber(carnaby, 'VO-', 3), 'VO-005')
  assert.equal(variationNumberTaken(carnaby, 'VO-002', null), true)
  assert.equal(variationNumberTaken(after, 'VO-003', null), true, 'a number moved away from is still never issued to a new variation')

  // A sent variation reopened and renumbered VO-002 → VO-006: VO-002 is allowed after the question naming VO-006.
  const renumbered = [
    { id: 'sent', voNumber: 'VO-006', status: 'open', statusHistory: [...sentHistory, { status: 'open' }], numberHistory: [{ from: 'VO-002', to: 'VO-006' }], sequence: 1 },
    { id: 'x', voNumber: 'VO-003', status: 'open', sequence: 2 },
  ]
  assert.deepEqual(choose(renumbered, '2'), {
    ok: true,
    number: 'VO-002',
    needsConfirm: 'VO-002 was on a variation sent to the client that is now VO-006. The client may already have a VO-002. Use VO-002 again for this variation?',
  })
  // The same when the variation that is now VO-006 is Submitted again.
  assert.deepEqual(choose(renumbered.map((row) => (row.id === 'sent' ? { ...row, status: 'submitted' } : row)), '2'), {
    ok: true,
    number: 'VO-002',
    needsConfirm: variationNumberReuseSentConfirm('VO-002', 'VO-006'),
  })
  // Its own number now (VO-006) is held by a live variation: taken.
  assert.deepEqual(choose(renumbered, '6'), { ok: false, message: 'VO-006 is already used on this job. Pick another number.' })

  // A number a LIVE variation holds now stays taken, whatever its status.
  for (const status of ['submitted', 'closed', 'open']) {
    const live = [
      { id: 'held', voNumber: 'VO-002', status, sequence: 1 },
      { id: 'x', voNumber: 'VO-003', status: 'open', sequence: 2 },
    ]
    assert.deepEqual(choose(live, '2'), { ok: false, message: 'VO-002 is already used on this job. Pick another number.' }, status)
  }

  // Never-sent cases are unchanged.
  const neverSent = [
    { id: 'gone', voNumber: 'VO-002', status: 'open', isDeleted: true },
    { id: 'moved', voNumber: 'VO-007', status: 'open', numberHistory: [{ from: 'VO-005', to: 'VO-007' }], sequence: 1 },
    { id: 'x', voNumber: 'VO-003', status: 'open', sequence: 2 },
  ]
  assert.deepEqual(choose(neverSent, '2'), { ok: true, number: 'VO-002', needsConfirm: variationNumberReuseRemovedConfirm('VO-002') })
  assert.deepEqual(choose(neverSent, '5'), { ok: true, number: 'VO-005', needsConfirm: variationNumberReuseRenumberedConfirm('VO-005', 'VO-007') })
  assert.deepEqual(choose(neverSent, '9'), { ok: true, number: 'VO-009', needsConfirm: null })

  // Precedence: when a never-sent removed variation and a sent one both had the number, the sent question wins.
  const both = [
    ...neverSent,
    { id: 'sentGone', voNumber: 'VO-008', status: 'closed', isDeleted: true, numberHistory: [{ from: 'VO-002', to: 'VO-008' }] },
  ]
  assert.deepEqual(choose(both, '2'), { ok: true, number: 'VO-002', needsConfirm: question })
  // A live renumbered sent variation is named ahead of a removed one.
  assert.deepEqual(choose([...both, ...renumbered.filter((row) => row.id === 'sent')], '2').ok, true)
  assert.equal(
    (choose([...both, ...renumbered.filter((row) => row.id === 'sent')], '2') as { needsConfirm: string }).needsConfirm,
    variationNumberReuseSentConfirm('VO-002', 'VO-006')
  )
})

test('1.109.0 drags still never reuse a number: removed, sent and moved-away numbers stay out of the pool', () => {
  const rows = [
    // Removed after it was sent: VO-002 is never handed out by a drag.
    { id: 'gone', voNumber: 'VO-002', status: 'open', isDeleted: true, submittedAt: 1_700_000_000_000 },
    // Closed; once VO-005.
    { id: 'c', voNumber: 'VO-004', status: 'closed', sequence: 3, numberHistory: [{ from: 'VO-005', to: 'VO-004' }] },
    { id: 'a', voNumber: 'VO-001', status: 'open', sequence: 1 },
    { id: 'b', voNumber: 'VO-003', status: 'open', sequence: 2 },
    // A duplicate of the removed sent VO-002 that no number change gave (older data): moved to a new number, never kept.
    { id: 'd', voNumber: 'VO-002', status: 'open', sequence: 4 },
  ]
  const plan = variationRenumberPlan({ rows, order: ['b', 'a', 'c', 'd'] })
  assert.equal(plan.refused, null)
  assert.deepEqual(plan.rows.map((row) => [row.id, row.to]), [['b', 'VO-001'], ['a', 'VO-003'], ['c', 'VO-004'], ['d', 'VO-006']])
  for (const row of plan.rows.filter((r) => r.changed)) {
    assert.ok(!['VO-002', 'VO-005'].includes(row.to), `${row.id} → ${row.to}`)
  }
})

// Review of #519 (S1, S4): only the row whose OWN last renumber gave it the number keeps it past a removed holder;
// any other open holder of that number (older duplicate data) is repaired.
test('1.109.0 plan: an older duplicate of a removed sent number is repaired; the row its own renumber gave keeps it', () => {
  // S4 case A: an open holder with no Change number history plus a removed Submitted duplicate → moved to a new number.
  const caseA = [
    { id: 'gone', voNumber: 'VO-002', status: 'submitted', isDeleted: true, voNumberLocked: true, sequence: 1 },
    { id: 'a', voNumber: 'VO-002', status: 'open', sequence: 2 },
    { id: 'b', voNumber: 'VO-003', status: 'open', sequence: 3 },
  ]
  assert.deepEqual(variationRenumberPlan({ rows: caseA }).rows.map((row) => [row.id, row.to]), [['a', 'VO-003'], ['b', 'VO-004']])
  // The same with a drag: still never VO-002 for anyone.
  for (const row of variationRenumberPlan({ rows: caseA, order: ['b', 'a'] }).rows) assert.notEqual(row.to, 'VO-002', row.id)

  // S1: removed Closed VO-002; open X VO-002 whose last numberHistory `to` is VO-002; open Y VO-002 with no history.
  const twoHolders = [
    { id: 'gone', voNumber: 'VO-002', status: 'closed', isDeleted: true, sequence: 1 },
    { id: 'x', voNumber: 'VO-002', status: 'open', sequence: 2, numberHistory: [{ from: 'VO-003', to: 'VO-002' }] },
    { id: 'y', voNumber: 'VO-002', status: 'open', sequence: 3 },
  ]
  const plan = variationRenumberPlan({ rows: twoHolders })
  assert.deepEqual(plan.rows.map((row) => [row.id, row.to]), [['x', 'VO-002'], ['y', 'VO-004']])
  const dragged = variationRenumberPlan({ rows: twoHolders, order: ['y', 'x'] })
  assert.deepEqual(dragged.rows.map((row) => [row.id, row.to]), [['y', 'VO-004'], ['x', 'VO-002']])
  // The same two-holder data with a removed variation never sent: X's number stays in the open pool, Y is moved.
  const neverSent = twoHolders.map((row) => (row.id === 'gone' ? { ...row, status: 'open' } : row))
  assert.deepEqual(variationRenumberPlan({ rows: neverSent }).rows.map((row) => [row.id, row.to]), [['x', 'VO-002'], ['y', 'VO-004']])
})
