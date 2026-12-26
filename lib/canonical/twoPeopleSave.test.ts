/** Two people save one task, sub contractor or wholesaler (questions 33, 85, 128); and question 109. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { derivedRowId, homeCompanyEditRefusal, subcontractorFirmFields, TASK_COPY, taskEditFields, taskWriteFields, wholesalerFields } from './index'
import {
  FIRM_CONTEXT, FIRM_EDITS, FIRM_OPENED, FIRM_STORED_CONTACTS, HOME_EDITS, TASK_EDITS, TASK_OPENED, taskEdit,
  WHOLESALER_CONTEXT, WHOLESALER_EDITS, WHOLESALER_OPENED, WHOLESALER_STORED_CONTACTS,
  twoPeopleSaveCases,
} from './twoPeopleSave.samples'

const MESSAGE = TASK_COPY.toasts.pdfReplaced
const [ONE, MIA, MAX] = ['one', 'mia', 'max'].map((name) => `https://f/${name}.jpg`)
const [FIRST, SECOND] = TASK_OPENED.items as { id: string; title: string }[]
const TEST = { id: 'I3', title: 'Test', description: '' }

test('a task: only what this person changed is written, over what is stored now', () => {
  const expected: Record<string, [fields: Record<string, unknown>, message?: string, refusal?: string]> = {
    'the due date moved meanwhile, completed here: both stay': [{ status: 'Completed', completedBy: 'Ben', completedAt: 1766490000000, completionImages: ['https://f/done.jpg'] }],
    'a checklist line added meanwhile, completed here: refused': [{ status: 'Completed', completedBy: 'Ben', completedAt: 1766490000000 }, undefined, TASK_COPY.errors.checklistChanged],
    'nothing changed here: nothing to write': [{}],
    'a photo added on each phone: both photos': [{ attachedImageURLs: [ONE, MIA, MAX] }],
    'a photo taken off here, another added meanwhile': [{ attachedImageURLs: [MIA] }],
    'a proof photo stored as a row by an older app stays as it is': [{ completionImages: [{ url: MIA, by: 'Mia' }, MAX] }],
    'both changed the PDF: the last one stays, with the message': [{ attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' }, MESSAGE],
    'the PDF changed here only: no message': [{ attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' }],
    'the old PDF taken off here, a new one put on meanwhile: the new one stays': [{}],
    'completed meanwhile, started here from an older screen: it stays completed': [{}],
    'completed twice: the first person and time stay': [{ status: 'Completed', completedBy: 'Ann', completedAt: 1766400000000 }],
    'reopened from a screen that showed it completed': [{ status: 'In Progress', completedBy: null, completedAt: null }],
    'each ticked one item: both ticks': [{ items: [FIRST, SECOND], completedItemIds: ['i1', 'I2'] }],
    'an item added meanwhile, one renamed and one taken off here': [{ items: [{ id: 'I1', title: 'First fix, both floors', description: '', by: 'Ann' }, TEST], completedItemIds: null }],
    'the items moved here, one added meanwhile': [{ items: [SECOND, FIRST, TEST], completedItemIds: null }],
    'a person added on each phone': [{ assignedOperativeIds: ['OP1', 'OP2', 'OP3'], assignedOperativeId: 'OP1', assignedManagerIds: ['M1'], assignedManagerId: 'M1' }],
    'one took the manager off, the other the operative: never nobody': [{ assignedOperativeIds: null, assignedOperativeId: null, assignedManagerIds: ['M1'], assignedManagerId: 'M1' }],
    'each took a different person off: never nobody': [{ assignedOperativeIds: ['OP1'], assignedOperativeId: 'OP1' }],
  }
  assert.deepEqual(Object.keys(expected), Object.keys(TASK_EDITS))
  for (const [name, [fields, message, refusal]] of Object.entries(expected)) {
    const input = taskEdit(TASK_EDITS[name])
    const before = structuredClone(input)
    assert.deepEqual(taskEditFields(input), { fields, message: message ?? null, ...(refusal ? { refusal } : {}) }, name)
    assert.deepEqual(input, before, `${name}: nothing given is changed`)
  }
})

test('a task: a tick alone leaves the checklist as it is stored, so an operative’s save is only their tick', () => {
  const input = taskEdit(TASK_EDITS['each ticked one item: both ticks'])
  // The list is written along with the ticks, unchanged: the operative's security rule sees one changed field.
  assert.deepEqual(taskWriteFields(input.stored, taskEditFields(input).fields).set, { items: input.stored.items, completedItemIds: ['i1', 'I2'] })
})

test('a task stored by an older app: items without an id are found, given their id, and nothing else is written', () => {
  const items = [{ title: 'First fix', by: 'Ann' }, { title: 'Second fix' }]
  const ids = items.map((item, index) => derivedRowId('T1', 'items', index, [item.title]))
  const opened = { ...TASK_OPENED, items: items.map(({ title }, index) => ({ id: ids[index], title, description: '' })) }
  const stored = { ...TASK_OPENED, status: 'todo', assignedOperativeIds: undefined, items }
  assert.deepEqual(taskEditFields({ stored, opened, next: { ...opened, title: 'Fit' } }).fields, { title: 'Fit' })
  const ticked = taskEditFields({ stored, opened, next: { ...opened, id: 't1', completedItemIds: [ids[1]] } }).fields
  assert.deepEqual(ticked.completedItemIds, [ids[1]])
  assert.equal((ticked.items as { by?: string }[]).length, 2, 'found in the other letter case too')
  // The one person of a task stored before there was a list.
  assert.deepEqual(taskEditFields({ stored, opened, next: { ...opened, assignedOperativeIds: ['OP1', 'OP2'] } }).fields.assignedOperativeIds, ['OP1', 'OP2'])
})

test('a task one person has open is written exactly as before', () => {
  let seed = 11
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const some = <T,>(list: T[]) => list.filter(() => random() < 0.5)
  const orNull = <T,>(list: T[]) => (list.length > 0 ? list : null)
  const edit = (was: Record<string, unknown>) => {
    const next = { ...was }
    const lists: [string, unknown[]][] = [['attachedImageURLs', [ONE, MIA, MAX]], ['completionImages', [ONE, MIA]], ['completionFiles', [MAX]], ['assignedManagerIds', ['M1', 'M2']], ['items', [FIRST, SECOND, TEST]]]
    for (const [key, all] of lists) {
      if (random() < 0.5) continue
      const held = (was[key] ?? []) as unknown[]
      next[key] = orNull([...some(held), ...some(all.filter((row) => !held.includes(row)))])
    }
    next.assignedManagerId = (next.assignedManagerIds as string[] | null)?.[0] ?? null
    const itemIds = ((next.items ?? []) as { id: string }[]).map((row) => row.id)
    const ticked = ((was.completedItemIds ?? []) as string[]).filter((id) => itemIds.includes(id))
    next.completedItemIds = orNull([...some(ticked), ...some(itemIds.filter((id) => !ticked.includes(id)))])
    if (random() < 0.3) next.title = `Task ${random()}`
    if (random() < 0.3) next.dueDate = Math.round(random() * 1e12)
    if (random() < 0.3) next.attachedFileURL = random() < 0.5 ? null : `https://f/${random()}.pdf`
    next.attachedFileName = next.attachedFileURL ? 'x.pdf' : null
    if (random() < 0.3) {
      next.status = was.status === 'Completed' ? 'In Progress' : ['In Progress', 'Completed'][Math.round(random())]
      Object.assign(next, next.status === 'Completed' ? { completedBy: 'Ben', completedAt: 1766490000000 } : { completedBy: null, completedAt: null })
    }
    return next
  }
  for (let n = 0; n < 3000; n += 1) {
    const stored = edit(TASK_OPENED)
    const next = edit(stored)
    const { fields, message } = taskEditFields({ stored, opened: stored, next })
    assert.equal(message, null)
    const after = (write: ReturnType<typeof taskWriteFields>) => ({ set: write.set, remove: [...write.remove].sort() })
    assert.deepEqual(after(taskWriteFields(stored, fields)), after(taskWriteFields(stored, next)), JSON.stringify([stored, next]))
  }
})

test('33: a sub contractor: a box this person did not change is left out, and their operative keeps what a colleague changed', () => {
  const fields = (name: string) => subcontractorFirmFields({ ...FIRM_OPENED, ...FIRM_EDITS[name] }, FIRM_CONTEXT)!.fields
  const own = { id: 'F1', createdAt: FIRM_OPENED.createdAtMs, updatedAt: FIRM_CONTEXT.nowMs }
  assert.deepEqual(fields('the address only: the name, trade and website are left out'), { ...own, address: '1 High St', contacts: FIRM_STORED_CONTACTS })
  assert.deepEqual(fields('an operative’s email here, their phone number changed meanwhile: both stay'), { ...own, contacts: [{ ...FIRM_STORED_CONTACTS[0], email: 'sam@x.test' }] })
  assert.deepEqual(fields('the website emptied'), { ...own, website: null, contacts: FIRM_STORED_CONTACTS })
})

test('33: a wholesaler: both people’s boxes, contacts and primary contact stay', () => {
  const [sam, bo] = WHOLESALER_STORED_CONTACTS
  const save = (name: string) => wholesalerFields({ ...WHOLESALER_OPENED, ...WHOLESALER_EDITS[name] }, WHOLESALER_STORED_CONTACTS, WHOLESALER_CONTEXT)
  const cy = { id: 'K3', name: 'Cy', email: 'cy@x.test', createdAt: Date.parse(WHOLESALER_CONTEXT.nowIso) }
  assert.deepEqual(save('the trade only: the contacts and the primary stay as a colleague left them').fields, { trade: 'Plumbing', contacts: [sam, bo], primaryContactId: 'K2' })
  assert.deepEqual(save('a contact’s phone here, their email changed meanwhile: both stay').fields, { contacts: [{ ...sam, phone: '07' }, bo], primaryContactId: 'K2' })
  assert.deepEqual(save('a contact added here and made the primary').fields, { contacts: [sam, { ...bo, isPrimary: false }, { ...cy, isPrimary: true }], primaryContactId: 'K3' })
  assert.deepEqual(save('the contact taken off here, another added meanwhile stays').fields, { contacts: [bo, { ...cy, isPrimary: false }], primaryContactId: 'K2' })
  const noContacts = { ...WHOLESALER_OPENED, contacts: [] }
  assert.equal(wholesalerFields(noContacts, WHOLESALER_STORED_CONTACTS, WHOLESALER_CONTEXT).fields, null, 'refused, as before')
  const optional = { ...WHOLESALER_CONTEXT, contactsOptional: true }
  assert.deepEqual(wholesalerFields(noContacts, WHOLESALER_STORED_CONTACTS, optional).fields, { contacts: [bo], primaryContactId: 'K2' }, 'the iPhone: a colleague’s contact stays')
  assert.deepEqual(wholesalerFields(noContacts, [sam], optional).fields, { contacts: [], primaryContactId: null })
  assert.deepEqual(wholesalerFields(noContacts, null, { nowIso: optional.nowIso, contactsOptional: true }).fields, { name: 'City', address: null, trade: 'Electrical', accountNumber: null, contacts: [], primaryContactId: null })
  // Ann took Sam off while Ben took Bo off: Ben's choice stands, never a wholesaler with nobody.
  const both = { ...WHOLESALER_OPENED, contacts: [WHOLESALER_OPENED.contacts[0], { id: 'K2', name: 'Bo', email: 'bo@x.test' }] }
  const left = wholesalerFields(WHOLESALER_OPENED, [bo], { ...WHOLESALER_CONTEXT, opened: both }).fields as { contacts: { id: string }[]; primaryContactId: string }
  assert.deepEqual([left.contacts.map((row) => row.id), left.primaryContactId], [['K1'], 'K1'])
  // Without the wholesaler as opened, the answer is the one every app has had.
  const { opened: _opened, ...before } = WHOLESALER_CONTEXT
  assert.deepEqual(wholesalerFields(WHOLESALER_OPENED, WHOLESALER_STORED_CONTACTS, before).fields, {
    name: 'City', address: null, trade: 'Electrical', accountNumber: null, contacts: [{ ...sam, email: 'sam@x.test', isPrimary: true }], primaryContactId: 'K1',
  })
})

test('109: a toggle, the trade, a leave setting or the phone number of a person of another company is refused', () => {
  const answers = Object.fromEntries(Object.entries(HOME_EDITS).map(([name, input]) => [name, homeCompanyEditRefusal(input)]))
  const sam = "Change this in Sam's own company."
  assert.deepEqual(answers, {
    'Materials in another company': sam,
    'the permissions map': sam,
    'the trade, the home company stored as a path': sam,
    'annual leave, no first name': "Change this in this person's own company.",
    'the employment start date, with a name': sam,
    'Timesheets on or off': sam,
    'the phone number only': sam,
    'nothing changed': null,
    'their own company, in another letter case': null,
    'an account that names no company': null,
  })
})

test('a wholesaler: a last contact taken off meanwhile stays off unless this person changed a contact', () => {
  const sample = (part: string) => {
    const found = twoPeopleSaveCases().filter((row) => row.function === 'wholesalerFields' && row.name.includes(part))
    assert.equal(found.length, 1, part)
    return (found[0].expected as { fields: { name?: string; contacts: Array<{ id: string; phone?: string }>; primaryContactId: string | null } }).fields
  }
  const nameOnly = sample('only the name changed here: it stays off')
  assert.equal(nameOnly.name, 'Best Pipes')
  assert.deepEqual([nameOnly.contacts, nameOnly.primaryContactId], [[], null])
  const phone = sample('its phone changed here: it comes back once')
  assert.deepEqual([phone.contacts.map((row) => [row.id, row.phone]), phone.primaryContactId], [[['K1', '0161']], 'K1'])
  assert.deepEqual(sample('never none').contacts.map((row) => row.id), ['K1'])
})
