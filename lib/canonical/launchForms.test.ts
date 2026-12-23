/** The Android launch forms: sub contractor editors (P106, P107), wholesalers (P27, P290), materials (P82, P340–P342). */
import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import * as R from './index.ts'

const NOW = Date.UTC(2026, 11, 22, 9)

test('P106: a firm needs a name and a trade; its text is trimmed and a blank website or address is removed on an edit', () => {
  assert.equal(R.subcontractorFirmFields({ id: 'F1', name: 'Steele', subcontractorType: ' ' }, { nowMs: NOW }), null)
  const write = R.subcontractorFirmFields({ id: 'F1', name: ' Steele ', subcontractorType: 'Roofing ', website: ' ', contacts: [{ id: 'c1', name: 'Sam Lee' }] }, { nowMs: NOW })!
  assert.deepEqual(write, {
    fields: {
      id: 'F1', name: 'Steele', subcontractorType: 'Roofing', website: null, address: null,
      contacts: [{ id: 'c1', name: 'Sam Lee', email: '', contactNumber: '', position: 'Installer', tradeType: null, createdAt: NOW }],
      createdAt: NOW, updatedAt: NOW,
    },
    timestampFields: ['createdAt', 'updatedAt'],
    contactTimestampFields: ['createdAt'],
  })
  const edit = R.subcontractorWriteFields({ ...write.fields, website: 'https://old.test', createdAt: 5 }, { ...write.fields, createdAt: 5 })
  assert.deepEqual(edit.remove, ['website'])
  assert.ok(!('documents' in write.fields), 'a firm save never carries its insurance and RAMS documents (1.80.0)')
})

test('P106: what the app reads back is what it saved, and the read firm can be saved again unchanged', () => {
  const write = R.subcontractorFirmFields({ id: 'F1', name: 'Steele', subcontractorType: 'Roofing', contacts: [{ id: 'c1', name: 'Sam Lee', position: 'Finance', createdAtMs: NOW - 9000 }], createdAtMs: NOW - 7000 }, { nowMs: NOW })!
  const read = R.parseSubcontractorDocument('F1', write.fields)!
  assert.deepEqual(R.subcontractorFirmFields(read, { nowMs: NOW }), write)
})

test('P106: the trades are the company’s own, each once, and the list filters by chip and text', () => {
  const firms = [
    { id: '1', name: 'Zed', subcontractorType: 'Roofing' },
    { id: '2', name: 'acme', subcontractorType: 'Electrical' },
    { id: '3', name: 'Beta', subcontractorType: 'roofing' },
  ]
  assert.deepEqual(R.subcontractorTrades([...firms, { subcontractorType: '' }]), ['Electrical', 'roofing', 'Roofing'])
  assert.deepEqual(R.subcontractorFirmList(firms).map((row) => row.id), ['2', '3', '1'])
  assert.deepEqual(R.subcontractorFirmList(firms, { trade: 'Roofing' }).map((row) => row.id), ['3', '1'])
  assert.deepEqual(R.subcontractorFirmList(firms, { trade: 'All', query: ' ELEC ' }).map((row) => row.id), ['2'])
})

test('P107: an operative needs a first and a last name, and an edit keeps their id and created time', () => {
  assert.equal(R.subcontractorContactFields({ id: 'c1', firstName: 'Sam', lastName: ' ' }, { nowMs: NOW }), null)
  assert.deepEqual(R.subcontractorContactFields({ id: 'c1', firstName: ' Sam ', lastName: 'van der Berg', tradeType: ' ', createdAtMs: 9 }, { nowMs: NOW }), {
    id: 'c1', name: 'Sam van der Berg', email: '', contactNumber: '', position: 'Installer', tradeType: null, createdAtMs: 9,
  })
  assert.deepEqual(R.subcontractorContactNameParts('Sam van der Berg'), { firstName: 'Sam', lastName: 'van der Berg' })
  assert.deepEqual([...R.SUBCONTRACTOR_CONTACT_POSITIONS], ['Finance', 'Contract Manager', 'Project Manager', 'Site Manager', 'Supervisor', 'Installer'])
})

test('P107: an edit keeps what is stored of the operatives, from a copy that is out of date', () => {
  const stored = [
    null,
    { name: 'Sam Lee', email: 'sam@x.test', contactNumber: '1', position: 'Finance', createdAt: { seconds: 5, nanoseconds: 7 }, fax: '9' },
    { id: 'c2', name: 'Pat Moor', email: '', contactNumber: '2', position: 'Supervisor', vip: true },
    { id: 'c3', name: ' ', email: 'blank@x.test' },
    { id: 'c4', name: 'Bo Fox', createdAt: 4 },
  ]
  const firm = R.parseSubcontractorDocument('F1', { name: 'Steele', subcontractorType: 'Roofing', contacts: stored })!
  const [sam, pat, bo] = firm.contacts
  assert.deepEqual([sam.idStored, pat.id, bo.id], [false, 'c2', 'c4'])
  // Since the editor opened: another device changed Pat's number, added Al, and took Bo off.
  const now = [stored[0], stored[1], { ...stored[2], contactNumber: '22' }, stored[3], { id: 'c5', name: 'Al New', email: 'al@x.test' }]
  const save = (contacts: R.SubcontractorContactInput[], context = {}) =>
    R.subcontractorFirmFields({ ...firm, contacts }, { nowMs: NOW, storedContacts: now, openedContacts: firm.contacts, ...context })!.fields.contacts as Array<Record<string, unknown> | null>
  const added = { id: 'c9', name: 'Cy Added', email: '', contactNumber: '', position: 'Installer', tradeType: null }
  const fresh = { ...added, createdAt: NOW }
  const samNow = { ...stored[1], id: sam.id }
  assert.deepEqual(save([...firm.contacts, added]), [null, samNow, now[2], stored[3], now[4], fresh], 'one contact added to a stale copy')
  assert.deepEqual(save(firm.contacts), [null, samNow, now[2], stored[3], now[4]], 'only the firm changed')
  // An edit: over the stored row, whose created time and other fields stay.
  const edited = save(firm.contacts.map((row) => (row === pat ? { ...row, email: 'p@x.test', contactNumber: '3' } : row)))
  assert.deepEqual(edited[2], { id: 'c2', name: 'Pat Moor', email: 'p@x.test', contactNumber: '3', position: 'Supervisor', tradeType: null, vip: true, createdAt: NOW })
  // Taken off here; and the person's own change to one taken off elsewhere is not lost.
  assert.deepEqual(save([pat, bo]).map((row) => row?.id), [undefined, 'c2', 'c3', 'c5'])
  assert.deepEqual(save([sam, pat, { ...bo, email: 'bo@x.test' }]).map((row) => row?.id), [undefined, sam.id, 'c2', 'c3', 'c5', 'c4'])
  // Without the opened copy nothing stored is removed; a document id in another letter case is the same firm.
  assert.deepEqual(save([pat], { openedContacts: null }).map((row) => row?.id), [undefined, undefined, 'c2', 'c3', 'c5'])
  assert.deepEqual((R.subcontractorFirmFields({ ...firm, id: 'f1' }, { nowMs: NOW, storedContacts: now, openedContacts: firm.contacts })!.fields.contacts as unknown[])[1], samNow)
  // Two stored rows with one id keep their own values.
  const twins = [{ id: 'x', name: 'One A', n: 1 }, { id: 'X', name: 'Two B', n: 2 }]
  const twinFirm = R.parseSubcontractorDocument('F1', { name: 'Steele', subcontractorType: 'Roofing', contacts: twins })!
  assert.deepEqual(R.subcontractorFirmFields(twinFirm, { nowMs: NOW, storedContacts: twins, openedContacts: twinFirm.contacts })!.fields.contacts, twins)
})

test('P290: a wholesaler contact stored without an id keeps its created time and unknown fields on a save', () => {
  const stored = [
    null as unknown as Record<string, unknown>,
    { name: 'Sam', email: 'Sam@x.test', createdAt: NOW - 5000, fax: '1' },
    { name: 'Orders', email: '', createdAt: NOW - 6000 },
  ]
  const read = R.parseWholesalerDocument('W1', { name: 'City', contacts: stored })!
  assert.deepEqual(read.contacts.map((row) => row.idStored), [false, false])
  const context = { nowIso: '2026-12-22T09:00:00Z', wholesalerId: 'W1' }
  const contacts = read.contacts.map((row) => ({ ...row, id: row.id.toUpperCase() }))
  const saved = R.wholesalerFields({ name: 'City', contacts: [{ ...contacts[0], phone: '07' }, contacts[1]] }, stored, context).fields!.contacts as Array<Record<string, unknown>>
  assert.equal(saved.length, 2, 'the contact stored without an email stays')
  assert.deepEqual(saved[0], { name: 'Sam', email: 'Sam@x.test', createdAt: NOW - 5000, fax: '1', id: contacts[0].id, isPrimary: true, phone: '07' })
  assert.equal(saved[1].createdAt, NOW - 6000)
  const otherCase = R.wholesalerFields({ name: 'City', contacts: [contacts[0]] }, stored, { ...context, wholesalerId: ' w1 ' }).fields!.contacts as Array<Record<string, unknown>>
  assert.deepEqual([otherCase[0].createdAt, otherCase[0].fax], [NOW - 5000, '1'], 'ids compare without case')
  // An older app that gives no wholesaler id saves as before: a new created time, the unknown field gone.
  const before = R.wholesalerFields({ name: 'City', contacts: [contacts[0]] }, stored, { nowIso: context.nowIso }).fields!.contacts as Array<Record<string, unknown>>
  assert.deepEqual([before[0].createdAt, 'fax' in before[0]], [NOW, false])
  // Stored contacts that are not a list are no contacts, not a crash.
  assert.equal((R.wholesalerFields({ name: 'City', contacts: [contacts[0]] }, { a: 1 } as never, context).fields!.contacts as unknown[]).length, 1)
  // A contact with a stored id is never matched by position, and a new contact is new.
  const fresh = R.wholesalerFields({ name: 'City', contacts: [{ id: 'new', name: 'Al', email: 'al@x.test' }] }, stored, context).fields!.contacts as Array<Record<string, unknown>>
  assert.deepEqual([fresh[0].id, fresh[0].createdAt], ['new', NOW])
})

test('P27: the last order counts orders, the last send either kind', () => {
  const wholesaler = { name: 'City', contacts: [{ name: 'Sam', email: 'sam@x.test' }] }
  const to = (email: string, wholesalerName?: string) => [{ email, wholesalerName }]
  const activity = R.wholesalerActivity(wholesaler, [
    { id: 'old', requestType: 'order', sentAtMs: 1, recipients: to('SAM@x.test') },
    { id: 'quote', requestType: 'quote', sentAtMs: 9, recipients: to('gone@x.test', 'CITY') },
    { id: 'other', requestType: 'order', sentAtMs: 10, recipients: to('pat@y.test', 'Town') },
  ])
  assert.deepEqual(activity, { recordIds: ['quote', 'old'], recentRecordIds: ['quote', 'old'], totalOrders: 1, lastSendMs: 9, lastOrderMs: 1 })
  assert.equal(R.wholesalerCity('1 High St, London, E1 6AN'), 'London')
})

test('P27: the delivery text takes what the phones hold, on the company’s clock', () => {
  const at = new Date('2026-10-25T09:00:00Z')
  const said = 'Sunday 25 October at 09:00'
  for (const value of [at, at.getTime(), at.toISOString()]) assert.equal(R.formatMaterialDeliveryRequired(value, 'Europe/London'), said)
  assert.equal(R.formatMaterialDeliveryRequired(at.getTime(), 'Pacific/Auckland'), 'Sunday 25 October at 22:00')
  // The email server runs the packed script in its own context, so the Date it passes is another class.
  const foreign = runInNewContext(`new Date(${at.getTime()})`) as Date
  assert.deepEqual([foreign instanceof Date, R.formatMaterialDeliveryRequired(foreign, 'Europe/London')], [false, said])
  for (const value of ['', 'soon', Number.NaN, null, undefined, true as never, false as never]) assert.equal(R.formatMaterialDeliveryRequired(value, 'Europe/London'), '')
})

test('P27: a job’s materials open on the chosen day, else the nearest day that has a line', () => {
  const dayKeys = ['2026-12-16', '2026-12-10', null, '2026-03-28', '2026-12-10', 'soon']
  const open = (selectedDayKey: string | null, days: ReadonlyArray<string | null> = dayKeys) => R.materialsNearestDayWithLines({ dayKeys: days, selectedDayKey })
  assert.deepEqual(['2026-12-16', '2026-12-14', '2026-12-13', '2027-05-01', '2026-01-01'].map((day) => open(day)), ['2026-12-16', '2026-12-16', '2026-12-10', '2026-12-16', '2026-03-28'])
  assert.deepEqual([open('2026-12-13', []), open('2026-12-13', [null]), open(null), open('today')], [null, null, null, null])
  // The clocks change on 29 March: one day either side is still as near.
  assert.equal(open('2026-03-29', ['2026-03-30', '2026-03-28']), '2026-03-28')
})

test('P27: a qualification is read as stored: nothing is made up for what is missing', () => {
  const bare = R.parseQualificationDocument('Q1', { name: ' First aid ', createdAt: { seconds: 1766000000, nanoseconds: 0 } })!
  assert.deepEqual(bare, {
    id: 'Q1', name: 'First aid', hasEndDate: false, endDateMs: null, createdAtMs: 1766000000000, updatedAtMs: 1766000000000, code: null, section: null,
    subsection: null, awardingBody: null, level: null, renewYears: null, renewalType: null, status: null, notes: null,
  })
  assert.deepEqual([R.parseQualificationDocument('Q1', { name: 'x' })!.createdAtMs, R.parseQualificationDocument('Q1', { name: ' ' }), R.parseQualificationDocument('', { name: 'x' }), R.parseQualificationDocument('Q1', null)], [null, null, null, null])
})

test('P27: the qualification library is kept by admins, and managers with the Qualifications toggle', () => {
  const can = R.canManageOrganisationQualifications
  for (const user of [{ adminAccess: true }, { isSuperAdmin: true, operativeMode: true }, { role: 'admin', qualifications: false }, { manager: true, qualifications: true }, { permissions: { manager: true, qualifications: true } }, { qualifications: true }]) assert.equal(can(user), true, JSON.stringify(user))
  for (const user of [null, undefined, [], 'admin', {}, { manager: true }, { manager: true, qualifications: false, permissions: { qualifications: true } }, { operativeMode: true, qualifications: true }]) assert.equal(can(user), false, JSON.stringify(user))
})

test('P82: up to six category chips, matching what is typed and never the typed one itself', () => {
  const used = ['Pipe', ' Cable ', 'Tray', 'pipe', '', null, 'Fixings', 'Lighting', 'Ducting', 'Pipe']
  assert.deepEqual(R.materialCategoryChips(used), ['Cable', 'Ducting', 'Fixings', 'Lighting', 'Pipe', 'pipe'])
  assert.deepEqual(R.materialCategoryChips(used, 'IN'), ['Ducting', 'Fixings', 'Lighting'])
  assert.deepEqual(R.materialCategoryChips(used, 'cable '), [])
  assert.deepEqual(R.materialCategoryChips(null, 'x'), [])
})

test('P340: an operative changes only the lines they added; everyone above that level any line', () => {
  const sam = { firstName: 'Sam', surname: 'Lee', email: 'sam@x.test', operativeMode: true }
  const can = (line: Record<string, unknown>, person: Record<string, unknown> | null = sam, userId: string | null = 'U-1', extra = {}) => R.canManageMaterialLine({ userId, person, ...extra }, line)
  assert.equal(can({ addedByUserId: 'U-1', addedBy: 'Pat' }), true)
  assert.equal(can({ addedByUserId: 'U-2', addedBy: 'Sam Lee' }), false, 'the stored id decides')
  assert.equal(can({ addedBy: ' sam LEE ' }), true)
  assert.equal(can({ addedBy: 'SAM@x.test' }), true)
  assert.equal(can({ addedBy: '' }, { operativeMode: true }), false)
  assert.equal(can({ addedBy: 'Sammy' }, sam, 'U-1', { accountName: 'Sammy' }), true)
  for (const person of [{ manager: true }, { adminAccess: true, operativeMode: true }, {}]) assert.equal(can({ addedByUserId: 'U-2' }, person), true)
  assert.equal(can({ addedByUserId: 'U-1' }, null), false)
  assert.equal(can({ addedByUserId: 'U-1' }, sam, null), false)
})

test('P342: a typed line becomes a catalogue item only for the catalogue’s keepers, and never a second one', () => {
  const line = { material: ' Copper pipe ', productCode: 'CP22', orderUnit: 'Reel', contentAmount: 50, contentMeasure: 'm', category: 'Pipe' }
  const make = (over: Record<string, unknown> = {}) =>
    R.materialCatalogueItemFromLine({ line, catalogue: [], viewer: { level: 'admin' }, newId: 'M1', nowMs: NOW, createdByUserId: 'U-1', createdByName: 'Ada', ...over })
  const made = make()!
  assert.deepEqual([made.documentId, made.set.name, made.set.productCode, made.set.orderUnit, made.set.contentAmount, made.set.createdAt, made.timestampFields], ['M1', 'Copper pipe', 'CP22', 'Reel', 50, NOW, ['createdAt']])
  assert.equal(make({ viewer: { level: 'manager' } }), null, 'the catalogue is admins only')
  assert.equal(make({ line: { ...line, catalogueItemId: 'M0' } }), null, 'picked from the catalogue')
  assert.equal(make({ line: { ...line, material: ' ' } }), null)
  assert.equal(make({ catalogue: [{ id: 'M0', name: 'COPPER  pipe', productCode: 'other' }] }), null, 'the same name')
  assert.equal(make({ catalogue: [{ id: 'M0', name: 'Other', productCode: 'cp22' }] }), null, 'the same code')
  assert.ok(make({ line: { ...line, productCode: '' }, catalogue: [{ id: 'M0', name: 'Other', productCode: '' }] }), 'two blank codes are not the same material')
  assert.equal(R.materialCatalogueDuplicate({ id: 'M0', name: 'Pipe' }, [{ id: 'M0', name: 'pipe' }]), null, 'never itself')
  for (const catalogue of [null, undefined, {} as never]) {
    assert.equal(make({ catalogue }), null, 'a catalogue that did not load is not an empty one')
    assert.equal(R.materialCatalogueDuplicate({ id: 'M1', name: 'Pipe' }, catalogue), null)
  }
})
