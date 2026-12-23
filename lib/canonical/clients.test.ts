/** Clients, Job types and a variation's job name (P561 to P568, P591): the rules in plain cases. */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canDeleteClient,
  canOpenClients,
  clientCreatedNotices,
  clientCreateDocument,
  clientEditFields,
  clientJobs,
  clientsListOrder,
  jobTypesRecoveredFromJobs,
  mergeJobTypeCatalogues,
  offlineAvailability,
  parseClientDocument,
  variationParentName,
  visibleJobs,
} from './index'
import { CLIENT_CONTEXT, CLIENT_JOBS, CLIENT_NOTICE_ROSTER, CLIENT_ROWS, CLIENT_VIEWERS, JOB_TYPE_DOCUMENTS, STORED_CLIENT } from './clients.samples'

const ID = '0F8FAD5B-D9CB-469F-A165-70867728950E'
const ids = (rows: ReadonlyArray<{ id: string }>) => rows.map((row) => row.id)

test('P568: clients in name order, capitals and accents ignored, one name twice by id, whatever order they came in', () => {
  const rows = CLIENT_ROWS.filter((row) => row.name)
  const expected = ['C1', 'C4', 'C2', 'C3', 'C5']
  assert.deepEqual(ids(clientsListOrder(rows)), expected)
  assert.deepEqual(ids(clientsListOrder([...rows].reverse())), expected)
  assert.deepEqual(ids(rows), ['C5', 'C2', 'C4', 'C1', 'C3'], 'the list given is not changed')
  assert.deepEqual(clientsListOrder(null), [])
})

test("P561: a client's jobs are both kinds, projects first, every status, never another client's", () => {
  assert.deepEqual(ids(clientJobs({ id: 'C1' }, CLIENT_JOBS, CLIENT_VIEWERS.admin, CLIENT_CONTEXT)), ['P1', 'P3', 'P4', 'S1'])
  assert.deepEqual(ids(clientJobs({ id: 'C2' }, CLIENT_JOBS, CLIENT_VIEWERS.admin, CLIENT_CONTEXT)), ['P2'])
  assert.deepEqual(clientJobs({ id: 'C9' }, CLIENT_JOBS, CLIENT_VIEWERS.admin, CLIENT_CONTEXT), [])
  assert.deepEqual(clientJobs({ id: '' }, CLIENT_JOBS, CLIENT_VIEWERS.admin, CLIENT_CONTEXT), [], 'jobs with no client belong to nobody')
})

test("P561: the page never shows anyone a job the job lists hide from them", () => {
  for (const [who, viewer] of Object.entries(CLIENT_VIEWERS)) {
    const seen = new Set(ids(visibleJobs(CLIENT_JOBS, viewer, CLIENT_CONTEXT)))
    for (const client of ['C1', 'C2', 'C9', '']) {
      for (const job of clientJobs({ id: client }, CLIENT_JOBS, viewer, CLIENT_CONTEXT)) assert.ok(seen.has(job.id), `${who} sees ${job.id}`)
    }
  }
  assert.deepEqual(ids(clientJobs({ id: 'C1' }, CLIENT_JOBS, CLIENT_VIEWERS.manager, CLIENT_CONTEXT)), ['P1', 'P3', 'P4', 'S1'])
  // Booked on P1, P2 (another client) and P4, which is hidden from them.
  assert.deepEqual(ids(clientJobs({ id: 'C1' }, CLIENT_JOBS, CLIENT_VIEWERS.operative, CLIENT_CONTEXT)), ['P1'])
  const shown = CLIENT_JOBS.map((job) => ({ ...job, hiddenOperativeUserIds: [] }))
  assert.deepEqual(ids(clientJobs({ id: 'C1' }, shown, CLIENT_VIEWERS.operative, CLIENT_CONTEXT)), ['P1', 'P4'], 'without the hide list they would see it')
  assert.deepEqual(clientJobs({ id: 'C1' }, CLIENT_JOBS, null, CLIENT_CONTEXT), [])
  assert.deepEqual(clientJobs({ id: 'C1' }, CLIENT_JOBS, CLIENT_VIEWERS.operative), [], 'nothing loaded yet: nothing shown')
})

test('P562: a new client reads back as it was typed, with "last changed" from the start', () => {
  const created = clientCreateDocument({ name: ' Acme ', email: ' a@b.test ' }, { id: ID, organizationId: 'ORG', createdAtMs: 1766482200000 })
  assert.ok(created.ok)
  assert.deepEqual([created.serverTimeFields, created.timestampFields, created.withWriteMetadata], [['updatedAt'], ['createdAt'], true])
  const read = parseClientDocument(ID, created.set)
  assert.equal(read?.name, 'Acme')
  assert.equal(read?.email, 'a@b.test')
  assert.deepEqual([created.set.phone, created.set.address, created.set.contactPerson], ['', '', ''])
  assert.deepEqual(clientCreateDocument({ name: ' ' }, { id: ID, organizationId: 'ORG', createdAtMs: 1 }), { ok: false, errors: ['missing_name'] })
  assert.deepEqual(clientCreateDocument(null, { id: '', organizationId: '', createdAtMs: NaN }), { ok: false, errors: ['missing_id', 'missing_organization', 'missing_created_at', 'missing_name'] })
})

test('P563: an edit writes only what changed; an emptied box is stored empty; the contact person is never touched', () => {
  const same = { name: 'Acme Ltd', email: 'office@acme.test', phone: '020', address: '1 High St' }
  assert.deepEqual(clientEditFields(STORED_CLIENT, same), { set: {}, remove: [], serverTimeFields: [], changed: false })
  assert.deepEqual(clientEditFields(STORED_CLIENT, { ...same, email: ' ' }).set, { email: '' })
  assert.deepEqual(clientEditFields(STORED_CLIENT, { ...same, contactPerson: 'Someone else' }).changed, false)
  assert.deepEqual(clientEditFields(STORED_CLIENT, { name: '' }).changed, false)
  // An older client with no email field: an empty box is not a change.
  assert.equal(clientEditFields({ id: 'C1', name: 'Acme Ltd' }, { name: 'Acme Ltd', email: '', phone: '' }).changed, false)
  assert.deepEqual(clientEditFields(null, { name: 'New' }).set, { name: 'New' })
})

test('P563: an edit compares with the client as the form opened it, so a change made elsewhere meanwhile is never undone', () => {
  // Ann opened Acme with one box empty; Ben fills it in on another device; Ann changes only the name and saves.
  const boxes = { name: STORED_CLIENT.name, email: STORED_CLIENT.email, phone: STORED_CLIENT.phone, address: STORED_CLIENT.address }
  for (const box of ['phone', 'email', 'address'] as const) {
    const opened = { ...STORED_CLIENT, [box]: '' }
    assert.deepEqual(clientEditFields(opened, { ...boxes, [box]: '', name: 'Acme Group' }).set, { name: 'Acme Group' }, box)
    const { [box]: _never, ...neverStored } = STORED_CLIENT
    assert.deepEqual(clientEditFields(neverStored, { ...boxes, [box]: '', name: 'Acme Group' }).set, { name: 'Acme Group' }, `${box}, never stored`)
  }
  // Ben renames it instead; Ann changes only the phone.
  assert.deepEqual(clientEditFields(STORED_CLIENT, { ...boxes, phone: '021' }).set, { phone: '021' })
  // Ann empties the phone she opened with: hers to clear.
  assert.deepEqual(clientEditFields(STORED_CLIENT, { ...boxes, phone: '' }).set, { phone: '' })
})

test('P564: the notice goes to every active admin but the one who added the client, with ids a retry repeats', () => {
  const send = (actor: Record<string, unknown> & { id: string }) => clientCreatedNotices({ id: ID, name: 'Acme' }, { organizationId: 'ORG', actor, roster: CLIENT_NOTICE_ROSTER as never })
  const first = send({ id: 'U-MG', firstName: 'Max', surname: 'Lee' })
  assert.deepEqual(first.map((row) => row.userId), ['U-AD', 'U-SU'])
  assert.deepEqual(first, send({ id: 'U-MG', firstName: 'Max', surname: 'Lee' }))
  assert.equal(new Set(first.map((row) => row.id)).size, 2)
  assert.deepEqual(send({ id: 'U-AD' }).map((row) => row.userId), ['U-SU'])
  assert.equal(first[0].message, 'Max Lee added a new client: Acme')
  assert.deepEqual(clientCreatedNotices({ id: '' }, { organizationId: 'ORG', actor: { id: 'U-MG' }, roster: CLIENT_NOTICE_ROSTER as never }), [])
})

test('P565: only admins delete a client; managers still open the page', () => {
  assert.equal(canDeleteClient({ role: 'admin' }), true)
  assert.equal(canDeleteClient({ role: 'manager', isSuperAdmin: true }), true)
  // An admin has no operative mode: a stray flag changes nothing.
  assert.equal(canDeleteClient({ role: 'admin', operativeMode: true }), true)
  const manager = { role: 'manager', manager: true }
  assert.deepEqual([canOpenClients(manager), canDeleteClient(manager)], [true, false])
  assert.equal(canDeleteClient(undefined), false)
})

test('P566: names come from the stored job documents, older field names included, and join the stored list once', () => {
  const recovered = jobTypesRecoveredFromJobs(JOB_TYPE_DOCUMENTS)
  assert.deepEqual(recovered, ['CAT A', 'CAT B', 'Decarbonisation', 'fit-out', 'Heritage', 'Snagging'])
  assert.deepEqual(jobTypesRecoveredFromJobs([...JOB_TYPE_DOCUMENTS].reverse()).length, recovered.length)
  assert.equal(mergeJobTypeCatalogues(['heritage'], recovered).filter((name) => name.toLowerCase() === 'heritage').length, 1)
  assert.deepEqual(jobTypesRecoveredFromJobs(null), [])
})

test('P567: job types and clients change online only', () => {
  for (const id of ['settings.job_types', 'clients.save', 'clients.delete']) assert.equal(offlineAvailability(id), 'onlineOnly')
})

test("P591: a variation's job name", () => {
  assert.equal(variationParentName({ jobNumber: ' J-1 ', siteName: ' Station Road ' }), 'J-1 · Station Road')
  assert.equal(variationParentName({ siteName: 'Station Road' }), 'Station Road')
  assert.equal(variationParentName({ jobNumber: 'J-1' }), 'J-1')
  assert.equal(variationParentName(null), 'Job')
})
