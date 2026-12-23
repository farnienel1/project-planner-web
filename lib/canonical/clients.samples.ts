/**
 * Contract fixtures for Clients and Job types (P561 to P568) and a variation's job name (P591, P596 c). Plain JSON in;
 * the expected answers are the rulebook's.
 */
import { clientCreatedNotices, clientCreateDocument, clientEditFields, clientJobs, clientsListOrder } from './clients'
import { canDeleteClient } from './navigationPages'
import { offlineAvailability } from './offlinePolicy'
import { jobTypesRecoveredFromJobs } from './operationsDocuments'
import { variationParentName } from './variationSaves'

const ID = '0F8FAD5B-D9CB-469F-A165-70867728950E'

/** As stored: capitals, an accent and two rows with one name. */
export const CLIENT_ROWS = [
  { id: 'C5', name: 'zed Homes' },
  { id: 'C2', name: 'Beta' },
  { id: 'C4', name: 'acme ltd' },
  { id: 'C1', name: 'Acme Ltd' },
  { id: 'C3', name: 'Élan' },
  { id: 'C6', name: '' },
]

const job = (id: string, collection: string, clientId: string | null, over: Record<string, unknown> = {}) => ({
  id, collection, jobNumber: id, siteName: `Site ${id}`, client: clientId ? { id: clientId, name: 'Acme Ltd' } : null, managerIds: ['MGR-OTHER'], ...over,
})
/** Small works first, as an app may hold them: the answer puts projects first. */
export const CLIENT_JOBS = [
  job('S1', 'smallWorks', 'c1'),
  job('P1', 'projects', 'C1'),
  job('P2', 'projects', 'C2'),
  job('P3', 'projects', 'C1', { isLive: false }),
  job('P4', 'projects', 'C1', { hiddenOperativeUserIds: ['U-OP'] }),
  job('P5', 'projects', null),
]

const role = (over: Record<string, boolean>) => ({ isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false, ...over })
const booking = (id: string, projectId: string) => ({ id, operativeId: 'OP-ROW', projectId, status: 'Confirmed' })
export const CLIENT_CONTEXT = {
  managers: [],
  operatives: [{ id: 'OP-ROW', email: 'olly@x.test' }],
  bookings: [booking('B1', 'P1'), booking('B2', 'P2'), booking('B4', 'P4')],
  managerSiteBookings: [],
  tasks: [],
}
export const CLIENT_VIEWERS = {
  admin: { role: role({ isAdmin: true }), ids: ['U-AD'], email: 'ada@x.test' },
  manager: { role: role({ isManager: true }), ids: ['U-MG'], email: 'max@x.test' },
  operative: { role: role({ isOperativeMode: true }), ids: ['U-OP'], email: 'olly@x.test' },
  'an operative with no jobs': { role: role({ isOperativeMode: true }), ids: ['U-NEW'], email: 'new@x.test' },
}

export const CLIENT_FORMS: Record<string, Record<string, string | null>> = {
  'every box': { name: '  Acme Ltd ', contactPerson: ' Jo ', email: ' office@acme.test ', phone: ' 020 ', address: ' 1 High St ' },
  'a name only: the other boxes are stored empty': { name: 'Beta' },
  'a blank name: refused': { name: '  ', email: 'a@b.test' },
}
const CREATED = { id: ID, organizationId: 'ORG', createdAtMs: 1766482200000 }

export const STORED_CLIENT = { id: 'C1', organizationId: 'ORG', name: 'Acme Ltd', contactPerson: 'Jo Park', email: 'office@acme.test', phone: '020', address: '1 High St', createdAt: 1766395800000 }
export const CLIENT_EDITS: Record<string, Record<string, string | null>> = {
  'nothing changed': { name: 'Acme Ltd', email: 'office@acme.test', phone: '020', address: '1 High St' },
  'only spaces added': { name: ' Acme Ltd ', email: 'office@acme.test ', phone: ' 020' },
  'the name': { name: 'Acme Group', email: 'office@acme.test', phone: '020' },
  'an emptied box is stored empty': { name: 'Acme Ltd', email: '', phone: '020' },
  'a box the form does not have is left alone': { name: 'Acme Ltd', phone: '021', email: null },
  'a blank name is never written': { name: ' ', phone: '021' },
}

/**
 * Somebody else changed the client while the form was open: the client as the form opened it, then the boxes at Save. The
 * change made elsewhere is not in what the app passes, and nothing it touched is written.
 */
export const CLIENT_EDITS_ELSEWHERE: Record<string, [Record<string, unknown>, Record<string, string | null>]> = {
  'opened with no phone, one added elsewhere meanwhile, only the name changed: the phone is not written': [
    { ...STORED_CLIENT, phone: '' }, { name: 'Acme Group', email: 'office@acme.test', phone: '', address: '1 High St' },
  ],
  'opened with no email or address field, both added elsewhere, the phone changed: only the phone': [
    { id: 'C1', name: 'Acme Ltd', phone: '020' }, { name: 'Acme Ltd', email: '', phone: '021', address: '' },
  ],
  'opened with a phone, changed elsewhere meanwhile, emptied here: emptied': [
    STORED_CLIENT, { name: 'Acme Ltd', email: 'office@acme.test', phone: '', address: '1 High St' },
  ],
}

const person = (id: string, email: string, roleName: string, over: Record<string, unknown> = {}) => ({ id, email, isActive: true, role: roleName, ...over })
export const CLIENT_NOTICE_ROSTER = [
  person('U-AD', 'ada@x.test', 'admin', { adminAccess: true }),
  person('U-SU', 'sue@x.test', 'admin', { isSuperAdmin: true }),
  person('U-MG', 'max@x.test', 'manager', { manager: true }),
  person('U-GO', 'gone@x.test', 'admin', { adminAccess: true, isActive: false }),
]
const ACTOR = { id: 'U-MG', email: 'max@x.test', firstName: 'Max', surname: 'Lee' }

/** Stored job documents, never parsed rows: old field names, a legacy word, a placeholder, a job naming no type. */
export const JOB_TYPE_DOCUMENTS = [
  { id: 'J1', data: { jobType: 'CAT A', customJobType: 'Heritage' } },
  { id: 'J2', data: { worksType: 'Snagging' } },
  { id: 'J3', data: { projectWorksType: 'fit-out' } },
  { id: 'J4', data: { jobType: { name: 'Decarbonisation' } } },
  { id: 'J5', data: { jobType: 'cat_b', customJobType: ' heritage ' } },
  { id: 'J6', data: { siteName: 'No type' } },
  { id: 'INITIAL-PLACEHOLDER', data: { jobType: 'Placeholder' } },
]

export function clientCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  push('clientsListOrder', 'capitals and accents ignored, one name twice', [CLIENT_ROWS], clientsListOrder as never)
  for (const [name, viewer] of Object.entries(CLIENT_VIEWERS)) push('clientJobs', name, [{ id: 'C1' }, CLIENT_JOBS, viewer, CLIENT_CONTEXT], clientJobs as never)
  push('clientJobs', 'nobody signed in', [{ id: 'C1' }, CLIENT_JOBS, null, CLIENT_CONTEXT], clientJobs as never)
  push('clientJobs', 'no client: never the jobs without one', [{ id: '' }, CLIENT_JOBS, CLIENT_VIEWERS.admin, CLIENT_CONTEXT], clientJobs as never)
  for (const [name, form] of Object.entries(CLIENT_FORMS)) push('clientCreateDocument', name, [form, CREATED], clientCreateDocument as never)
  push('clientCreateDocument', 'an id the app did not make, no company, no time', [{ name: 'Beta' }, { id: 'c1', organizationId: '' }], clientCreateDocument as never)
  for (const [name, form] of Object.entries(CLIENT_EDITS)) push('clientEditFields', name, [STORED_CLIENT, form], clientEditFields as never)
  for (const [name, [opened, form]] of Object.entries(CLIENT_EDITS_ELSEWHERE)) push('clientEditFields', name, [opened, form], clientEditFields as never)
  for (const name of ['added by a manager: every active admin', 'a retry: the same rows']) {
    push('clientCreatedNotices', name, [{ id: ID, name: ' Acme Ltd ' }, { organizationId: 'ORG', actor: ACTOR, roster: CLIENT_NOTICE_ROSTER }], clientCreatedNotices as never)
  }
  push('clientCreatedNotices', 'added by an admin: the other admin', [{ id: ID, name: 'Acme Ltd' }, { organizationId: 'ORG', actor: { id: 'U-AD', email: 'ada@x.test' }, roster: CLIENT_NOTICE_ROSTER }], clientCreatedNotices as never)
  for (const [name, user] of [
    ['an admin', { role: 'admin' }],
    ['a super admin', { role: 'manager', isSuperAdmin: true }],
    ['a manager', { role: 'manager', manager: true, operatives: true }],
    ['an operative', { role: 'operative', operativeMode: true }],
    ['a person with no user level', { firstName: 'Lee' }],
    ['not known yet', null],
  ] as const) push('canDeleteClient', name, [user], canDeleteClient)
  push('jobTypesRecoveredFromJobs', 'old field names, a legacy word, a placeholder and a job with no type', [JOB_TYPE_DOCUMENTS], jobTypesRecoveredFromJobs as never)
  push('jobTypesRecoveredFromJobs', 'no jobs', [[]], jobTypesRecoveredFromJobs as never)
  for (const id of ['settings.job_types', 'clients.save', 'clients.delete']) push('offlineAvailability', id, [id], offlineAvailability)
  for (const [name, value] of [
    ['both', { jobNumber: ' J-1 ', siteName: ' Station Road ' }],
    ['the site name only', { jobNumber: '', siteName: 'Station Road' }],
    ['the job number only', { jobNumber: 'J-1', siteName: null }],
    ['neither', { jobNumber: ' ', siteName: '' }],
  ] as const) push('variationParentName', name, [value], variationParentName as never)
  return out
}
