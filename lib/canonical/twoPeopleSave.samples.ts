/**
 * Contract fixtures for two people saving one record (owner: "keep both people's changes"): a task (`taskEditFields`), a
 * sub contractor (`subcontractorFirmFields` with `opened`), a wholesaler (`wholesalerFields` with `opened`); and an
 * edit of a person whose own company is another one (`homeCompanyEditRefusal`). Plain JSON in; the expected answers are
 * the rulebook's.
 */
import { homeCompanyEditRefusal } from './orgSession'
import { wholesalerFields } from './operationsDocuments'
import { subcontractorFirmFields } from './subcontractorForms'
import { taskEditFields } from './taskEdit'

type Fields = Record<string, unknown>

// MARK: - Tasks

const item = (id: string, title: string) => ({ id, title, description: '' })
/** `taskFields` of the task as this person's screen opened it. */
export const TASK_OPENED: Fields = {
  id: 'T1', projectId: 'P1', title: 'Fit lights', details: '', status: 'To Do', priority: 'Normal',
  assignedOperativeId: 'OP1', assignedManagerId: null, assignedOperativeIds: ['OP1'], assignedManagerIds: null,
  dueDate: 1766275200000, completionNotes: null, completionImages: null, completionFiles: null, completedAt: null, completedBy: null,
  attachedImageURLs: ['https://f/one.jpg'], attachedFileURL: 'https://f/old.pdf', attachedFileName: 'old.pdf', attachedSiteAuditId: null, attachedSiteAuditTitle: null,
  items: [item('I1', 'First fix'), item('I2', 'Second fix')], completedItemIds: null, createdBy: 'Ann',
}
const COMPLETED: Fields = { status: 'Completed', completedBy: 'Ann', completedAt: 1766400000000 }
const BEN_DONE: Fields = { status: 'Completed', completedBy: 'Ben', completedAt: 1766490000000 }

/** What a colleague saved meanwhile, what this person changed, and (Reopen) what else their screen showed. */
export const TASK_EDITS: Record<string, { meanwhile: Fields; change: Fields; shown?: Fields }> = {
  'the due date moved meanwhile, completed here: both stay': { meanwhile: { dueDate: 1766620800000 }, shown: { completedItemIds: ['I1', 'I2'] }, change: { ...BEN_DONE, completionImages: ['https://f/done.jpg'] } },
  'a checklist line added meanwhile, completed here: refused': { meanwhile: { items: [item('I1', 'First fix'), item('I2', 'Second fix'), item('I3', 'Test')] }, shown: { completedItemIds: ['I1', 'I2'] }, change: BEN_DONE },
  'nothing changed here: nothing to write': { meanwhile: { title: 'Fit all lights', attachedImageURLs: null }, change: {} },
  'a photo added on each phone: both photos': { meanwhile: { attachedImageURLs: ['https://f/one.jpg', 'https://f/mia.jpg'] }, change: { attachedImageURLs: ['https://f/one.jpg', 'https://f/max.jpg'] } },
  'a photo taken off here, another added meanwhile': { meanwhile: { attachedImageURLs: ['https://f/one.jpg', 'https://f/mia.jpg'] }, change: { attachedImageURLs: null } },
  'a proof photo stored as a row by an older app stays as it is': { meanwhile: { completionImages: [{ url: 'https://f/mia.jpg', by: 'Mia' }] }, change: { completionImages: ['https://f/max.jpg'] } },
  'both changed the PDF: the last one stays, with the message': { meanwhile: { attachedFileURL: 'https://f/mia.pdf', attachedFileName: 'mia.pdf' }, change: { attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' } },
  'the PDF changed here only: no message': { meanwhile: { title: 'Fit all lights' }, change: { attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' } },
  'the old PDF taken off here, a new one put on meanwhile: the new one stays': { meanwhile: { attachedFileURL: 'https://f/mia.pdf', attachedFileName: 'mia.pdf' }, change: { attachedFileURL: null, attachedFileName: null } },
  'completed meanwhile, started here from an older screen: it stays completed': { meanwhile: COMPLETED, change: { status: 'In Progress' } },
  'completed twice: the first person and time stay': { meanwhile: COMPLETED, change: BEN_DONE },
  'reopened from a screen that showed it completed': { meanwhile: COMPLETED, shown: COMPLETED, change: { status: 'In Progress', completedBy: null, completedAt: null } },
  'each ticked one item: both ticks': { meanwhile: { completedItemIds: ['i1'] }, change: { completedItemIds: ['I2'] } },
  'an item added meanwhile, one renamed and one taken off here': {
    meanwhile: { items: [{ ...item('I1', 'First fix'), by: 'Ann' }, item('I2', 'Second fix'), item('I3', 'Test')], completedItemIds: ['I2'] },
    change: { items: [item('I1', 'First fix, both floors')] },
  },
  'the items moved here, one added meanwhile': {
    meanwhile: { items: [item('I1', 'First fix'), item('I2', 'Second fix'), item('I3', 'Test')] },
    change: { items: [item('I2', 'Second fix'), item('I1', 'First fix')] },
  },
  'a person added on each phone': { meanwhile: { assignedOperativeIds: ['OP1', 'OP2'] }, change: { assignedOperativeIds: ['OP1', 'OP3'], assignedManagerIds: ['M1'], assignedManagerId: 'M1' } },
  'one took the manager off, the other the operative: never nobody': {
    shown: { assignedManagerIds: ['M1'], assignedManagerId: 'M1' }, meanwhile: { assignedManagerIds: null, assignedManagerId: null },
    change: { assignedOperativeIds: null, assignedOperativeId: null },
  },
  'each took a different person off: never nobody': {
    shown: { assignedOperativeIds: ['OP1', 'OP2'] }, meanwhile: { assignedOperativeIds: ['OP2'], assignedOperativeId: 'OP2' }, change: { assignedOperativeIds: ['OP1'] },
  },
}
export const taskEdit = ({ meanwhile, change, shown }: { meanwhile: Fields; change: Fields; shown?: Fields }) => {
  const opened = { ...TASK_OPENED, ...shown }
  return { stored: { ...opened, ...meanwhile }, opened, next: { ...opened, ...change } }
}

// MARK: - Sub contractors and wholesalers

const NOW = 1766484000000
const LEE = { id: 'C1', name: 'Sam Lee', email: '', contactNumber: '1', position: 'Finance', tradeType: null, createdAtMs: 1766000000000 }
export const FIRM_OPENED = { id: 'F1', name: 'Steele', subcontractorType: 'Roofing', website: 'steele.test', address: null, createdAtMs: 1766000000000, contacts: [LEE] }
export const FIRM_STORED_CONTACTS = [{ id: 'C1', name: 'Sam Lee', email: '', contactNumber: '22', position: 'Finance', tradeType: null, createdAt: 1766000000000, fax: '9' }]
export const FIRM_EDITS: Record<string, Fields> = {
  'the address only: the name, trade and website are left out': { address: '1 High St' },
  'an operative\u2019s email here, their phone number changed meanwhile: both stay': { contacts: [{ ...LEE, email: 'sam@x.test' }] },
  'the website emptied': { website: '' },
}

export const WHOLESALER_OPENED = { name: 'City', address: null, trade: 'Electrical', accountNumber: null, contacts: [{ id: 'K1', name: 'Sam', email: 'sam@x.test', isPrimary: true }] }
export const WHOLESALER_STORED_CONTACTS = [
  { id: 'K1', name: 'Sam', email: 'new@x.test', isPrimary: false, createdAt: 1766000000000, fax: '9' },
  { id: 'K2', name: 'Bo', email: 'bo@x.test', isPrimary: true, createdAt: 1766100000000 },
]
export const WHOLESALER_EDITS: Record<string, Fields> = {
  'the trade only: the contacts and the primary stay as a colleague left them': { trade: 'Plumbing' },
  'a contact\u2019s phone here, their email changed meanwhile: both stay': { contacts: [{ id: 'K1', name: 'Sam', email: 'sam@x.test', phone: '07', isPrimary: true }] },
  'a contact added here and made the primary': { contacts: [{ id: 'K1', name: 'Sam', email: 'sam@x.test', isPrimary: false }, { id: 'K3', name: 'Cy', email: 'cy@x.test', isPrimary: true }] },
  'the contact taken off here, another added meanwhile stays': { contacts: [{ id: 'K3', name: 'Cy', email: 'cy@x.test' }] },
}
export const FIRM_CONTEXT = { nowMs: NOW, storedContacts: FIRM_STORED_CONTACTS, opened: FIRM_OPENED }
export const WHOLESALER_CONTEXT = { nowIso: '2025-12-23T10:00:00Z', wholesalerId: 'W1', opened: WHOLESALER_OPENED, storedPrimaryContactId: 'K2' }

// MARK: - A person whose own company is another one

export const HOME_EDITS: Record<string, Parameters<typeof homeCompanyEditRefusal>[0]> = {
  'Materials in another company': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['permissions.materials', 'materials', 'updatedAt'], firstName: 'Sam' },
  'the permissions map': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['permissions'], firstName: 'Sam' },
  'the trade, the home company stored as a path': { organizationId: 'B', homeOrganizationId: 'organizations/A', changedFields: ['tradeTypePreset'], firstName: ' Sam ' },
  'annual leave, no first name': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['annualLeaveEnabled'], firstName: '' },
  'the employment start date, with a name': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['firstName', 'employmentStartDate'], firstName: 'Sam' },
  'Timesheets on or off': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['timesheetsEnabled'], firstName: 'Sam' },
  'the phone number only': { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['mobileNumber', 'updatedAt'], firstName: 'Sam' },
  'nothing changed': { organizationId: 'B', homeOrganizationId: 'A', changedFields: [], firstName: 'Sam' },
  'their own company, in another letter case': { organizationId: 'a', homeOrganizationId: 'A', changedFields: ['materials', 'tradeTypePreset', 'annualLeaveEnabled'], firstName: 'Sam' },
  'an account that names no company': { organizationId: 'B', homeOrganizationId: null, changedFields: ['materials'], firstName: 'Sam' },
}

export function twoPeopleSaveCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, edit] of Object.entries(TASK_EDITS)) push('taskEditFields', name, [taskEdit(edit)], taskEditFields as never)
  for (const [name, change] of Object.entries(FIRM_EDITS)) push('subcontractorFirmFields', `opened: ${name}`, [{ ...FIRM_OPENED, ...change }, FIRM_CONTEXT], subcontractorFirmFields as never)
  for (const [name, change] of Object.entries(WHOLESALER_EDITS)) push('wholesalerFields', `opened: ${name}`, [{ ...WHOLESALER_OPENED, ...change }, WHOLESALER_STORED_CONTACTS, WHOLESALER_CONTEXT], wholesalerFields as never)
  const contactsOptional = { ...WHOLESALER_CONTEXT, contactsOptional: true }
  push('wholesalerFields', 'contactsOptional: the last contact taken off, another added meanwhile stays', [{ ...WHOLESALER_OPENED, contacts: [] }, WHOLESALER_STORED_CONTACTS, contactsOptional], wholesalerFields as never)
  push('wholesalerFields', 'contactsOptional: the last contact taken off', [{ ...WHOLESALER_OPENED, contacts: [] }, WHOLESALER_STORED_CONTACTS.slice(0, 1), contactsOptional], wholesalerFields as never)
  const others = [{ ...WHOLESALER_OPENED.contacts[0] }, { id: 'K2', name: 'Bo', email: 'bo@x.test' }]
  push('wholesalerFields', 'opened: each took the other contact off: never none', [{ ...WHOLESALER_OPENED, contacts: others.slice(0, 1) }, WHOLESALER_STORED_CONTACTS.slice(1), { ...WHOLESALER_CONTEXT, opened: { ...WHOLESALER_OPENED, contacts: others } }], wholesalerFields as never)
  const lastOff = { ...WHOLESALER_CONTEXT, opened: { ...WHOLESALER_OPENED, contacts: others.slice(0, 1) } }
  push('wholesalerFields', 'opened: the last contact taken off meanwhile, only the name changed here: it stays off', [{ ...WHOLESALER_OPENED, name: 'Best Pipes', contacts: others.slice(0, 1) }, [], lastOff], wholesalerFields as never)
  push('wholesalerFields', 'opened: the last contact taken off meanwhile, its phone changed here: it comes back once', [{ ...WHOLESALER_OPENED, contacts: [{ ...others[0], phone: '0161' }] }, [{ id: others[0].id, name: '', email: '' }], lastOff], wholesalerFields as never)
  for (const [name, input] of Object.entries(HOME_EDITS)) push('homeCompanyEditRefusal', name, [input], homeCompanyEditRefusal as never)
  return out
}
