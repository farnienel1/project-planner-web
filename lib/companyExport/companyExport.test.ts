import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync, strToU8 } from 'fflate'
import { OPERATIONAL_COLLECTION_PATHS } from '../canonical/organizationSettings'
import { canExportCompanyData } from './access'
import { companyExportEntries, companyExportFileName, companyExportZip, organizationSlug } from './archive'
import { CSV_BOM, cellText, escapeCsvCell, flattenRow, toCsv } from './csv'
import { fileReferencesInDocument, storagePathFromValue } from './files'
import {
  EXCLUDED_COLLECTIONS,
  EXPORT_FILES,
  fileForDocument,
  fileForSettingsDocument,
  isExcludedFieldName,
  operationalCollectionNames,
  organizationCollectionReads,
  sanitizeDocument,
} from './sources'
import { exportDocument, exportValue, isoInZone } from './values'
import { hidden, loadWithFakeFirestore, refused, resetFirestore, store, unreadable } from '../testing/firestoreFake'

const LONDON = 'Europe/London'

/** A Firestore Timestamp look-alike (the SDK class is recognised by shape). */
function timestamp(iso: string) {
  const ms = Date.parse(iso)
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000, toDate: () => new Date(ms) }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i += 1
    } else cell += ch
  }
  return rows
}

// ─── Values: timestamps in the organisation zone ─────────────────────────────

test('timestamps become organisation-zone ISO text with the offset (GMT and BST)', () => {
  assert.equal(exportValue(timestamp('2026-11-03T14:05:09.000Z'), LONDON), '2026-11-03T14:05:09+00:00')
  assert.equal(exportValue(timestamp('2026-07-01T23:30:00.000Z'), LONDON), '2026-07-02T00:30:00+01:00')
  assert.equal(exportValue(new Date('2026-07-01T23:30:00Z'), 'Pacific/Auckland'), '2026-07-02T11:30:00+12:00')
  assert.equal(isoInZone(new Date('2026-01-15T09:00:00Z'), 'America/New_York'), '2026-01-15T04:00:00-05:00')
  // A Timestamp that went through JSON keeps only its numbers.
  assert.equal(exportValue({ seconds: 1793664000, nanoseconds: 0 }, LONDON), '2026-11-03T00:00:00+00:00')
  assert.equal(exportValue({ _seconds: 1793664000, _nanoseconds: 0 }, LONDON), '2026-11-03T00:00:00+00:00')
})

test('day keys, GeoPoints, references and nested values are kept plain', () => {
  const data = exportDocument(
    {
      date: '2026-11-03',
      pin: { latitude: 51.5, longitude: -0.12, isEqual: () => true },
      ref: { path: 'organizations/o1', id: 'o1', firestore: {} },
      nested: { at: timestamp('2026-11-03T08:00:00Z'), list: [timestamp('2026-11-03T08:00:00Z'), 2] },
      skip: undefined,
    },
    LONDON
  )
  assert.deepEqual(data, {
    date: '2026-11-03',
    nested: { at: '2026-11-03T08:00:00+00:00', list: ['2026-11-03T08:00:00+00:00', 2] },
    pin: { latitude: 51.5, longitude: -0.12 },
    ref: 'organizations/o1',
  })
})

// ─── CSV ─────────────────────────────────────────────────────────────────────

test('CSV starts with a UTF-8 BOM and survives the zip byte for byte', () => {
  const csv = toCsv([{ name: 'Zoë £5' }])
  assert.ok(csv.startsWith(CSV_BOM))
  const zipped = companyExportZip({ 'a.csv': csv }, new Date('2026-11-03T12:00:00Z'))
  const bytes = unzipSync(zipped)['a.csv']
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  assert.deepEqual([...bytes], [...strToU8(csv)])
})

test('nested maps flatten to dotted columns and arrays join with "; "', () => {
  assert.deepEqual(flattenRow({ a: { b: { c: 1 } }, e: {}, tags: ['x', 'y'] }), {
    'a.b.c': 1,
    e: '',
    tags: ['x', 'y'],
  })
  assert.equal(cellText(['x', 'y', 3, true]), 'x; y; 3; true')
  assert.equal(cellText([{ id: 'r1' }, 'z']), '{"id":"r1"}; z')
  assert.equal(cellText(null), '')
  assert.equal(cellText(12.5), '12.5')
})

test('commas, quotes and newlines are escaped (RFC 4180) and formulas are neutralised', () => {
  assert.equal(escapeCsvCell('plain'), 'plain')
  assert.equal(escapeCsvCell('a,b'), '"a,b"')
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""')
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"')
  assert.equal(escapeCsvCell('line1\r\nline2'), '"line1\r\nline2"')
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)")
  assert.equal(escapeCsvCell('@cmd'), "'@cmd")
  assert.equal(escapeCsvCell('-2+cmd|x'), "'-2+cmd|x")
  assert.equal(escapeCsvCell('+44 7700 900123'), '+44 7700 900123')
  assert.equal(escapeCsvCell('-12.5'), '-12.5')

  const csv = toCsv([{ note: 'a, "b"\nc', amount: 12.5 }], { leading: ['note'] })
  const rows = parseCsv(csv.slice(1))
  assert.deepEqual(rows, [
    ['note', 'amount'],
    ['a, "b"\nc', '12.5'],
  ])
})

test('CSV columns: leading first, the rest sorted; rows missing a column are blank', () => {
  const rows = parseCsv(toCsv([{ z: 1, documentId: 'd1', a: 'x' }, { documentId: 'd2', m: { n: true } }], { leading: ['documentId'] }).slice(1))
  assert.deepEqual(rows, [
    ['documentId', 'a', 'm.n', 'z'],
    ['d1', 'x', '', '1'],
    ['d2', '', 'true', ''],
  ])
})

test('a map keyed by ids that would make too many columns becomes one JSON column', () => {
  const reviews = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`entry${i}`, { decision: 'approved' }]))
  const rows = parseCsv(toCsv([{ documentId: 's1', reviews, status: 'signed' }], { maxColumns: 10 }).slice(1))
  assert.deepEqual(rows[0], ['documentId', 'reviews', 'status'])
  assert.deepEqual(JSON.parse(rows[1][1]), reviews)
})

// ─── Collection list ─────────────────────────────────────────────────────────

test('every plain OPERATIONAL_COLLECTION_PATHS collection is read; templated ones live in settings', () => {
  const read = organizationCollectionReads({ includeNotifications: false }).map((entry) => entry.collection)
  // 1.30.0: personal site audits are private to their creator (admins cannot read them), so the export leaves them out.
  for (const name of operationalCollectionNames()) if (!EXCLUDED_COLLECTIONS[name]) assert.ok(read.includes(name), `${name} is read`)
  assert.ok(EXCLUDED_COLLECTIONS.personalSiteAudits)
  for (const name of ['priceWorkItems', 'expenseItems', 'payeClaimReports']) assert.ok(read.includes(name), `${name} is read`)
  // Scan 16 Nov: the price work / expense review decisions are exported, and leave adjustments have their own file.
  const reads = organizationCollectionReads({ includeNotifications: false })
  assert.equal(reads.find((entry) => entry.collection === 'payeClaimReviews')?.file, 'payeClaimReviews')
  assert.equal(reads.find((entry) => entry.collection === 'annualLeaveAdjustments')?.file, 'annualLeaveAdjustments')
  for (const [key, path] of Object.entries(OPERATIONAL_COLLECTION_PATHS)) {
    const plain = /^organizations\/\{orgId\}\/[A-Za-z]+$/.test(path)
    const inSettings = path.startsWith('organizations/{orgId}/settings/')
    const storageOnly = key === 'healthSafetyEvidence'
    assert.ok(plain || inSettings || storageOnly, `${key} (${path}) is covered`)
  }
  assert.ok(read.includes('settings'))
  for (const name of ['managerSiteBookings', 'operativeDayRateHistory', 'warningResolutions', 'operatives', 'managers']) {
    assert.ok(read.includes(name), `${name} is read`)
  }
  assert.ok(!read.includes('notifications'))
  for (const excluded of Object.keys(EXCLUDED_COLLECTIONS)) assert.ok(!read.includes(excluded))
  assert.equal(new Set(read).size, read.length)
})

test('notifications are read only when chosen; variations fall back to per-job queries', () => {
  const reads = organizationCollectionReads({ includeNotifications: true })
  assert.equal(reads.find((entry) => entry.collection === 'notifications')?.optional, true)
  assert.equal(reads.find((entry) => entry.collection === 'variations')?.perJobFallbackField, 'parentId')
})

test('settings documents are routed to their own files', () => {
  assert.equal(fileForSettingsDocument('timesheet_U1_1793750400'), 'timesheets')
  assert.equal(fileForSettingsDocument('deadlines_projects_ABC'), 'deadlines')
  assert.equal(fileForSettingsDocument('deadlineAssignments'), 'deadlines')
  assert.equal(fileForSettingsDocument('variations_JOB1'), 'variationLogs')
  assert.equal(fileForSettingsDocument('variationItem_V1'), 'variationLogs')
  assert.equal(fileForSettingsDocument('healthSafety_smallWorks_ABC'), 'healthSafety')
  assert.equal(fileForSettingsDocument('jobTypes'), 'settings')
})

// ─── Exclusions ──────────────────────────────────────────────────────────────

test('tokens, secrets, Stripe ids and tax ids are removed at any depth; billing keeps plan status', () => {
  for (const key of ['pushTokens', 'pushTokenUpdatedAt', 'accountConfirmToken', 'apiKey', 'stripeCustomerId', 'vatNumber', 'utrNumber', 'clientSecret']) {
    assert.ok(isExcludedFieldName(key), key)
  }
  for (const key of ['passwordSet', 'dayRate', 'email', 'profilePhotoURL']) assert.ok(!isExcludedFieldName(key), key)

  const user = sanitizeDocument({ email: 'a@b.c', pushTokens: ['t'], passwordSet: true, nested: { fcmToken: 'x', ok: 1 }, rows: [{ apiKey: 'k', name: 'n' }] })
  assert.deepEqual(user, { email: 'a@b.c', passwordSet: true, nested: { ok: 1 }, rows: [{ name: 'n' }] })

  const org = sanitizeDocument(
    {
      name: 'Acme',
      billing: { status: 'active', billingInterval: 'month', stripeCustomerId: 'cus_1', mrrPence: 5000, lastPaymentAt: 'x', currentPeriodEnd: 'y' },
      subscription: { status: 'active', planKey: 'month', stripeSubscriptionId: 'sub_1' },
    },
    'organization'
  )
  assert.deepEqual(org, {
    name: 'Acme',
    billing: { status: 'active', billingInterval: 'month', currentPeriodEnd: 'y' },
    subscription: { status: 'active', planKey: 'month' },
  })
})

// ─── Files ───────────────────────────────────────────────────────────────────

test('uploaded files are found by URL, gs:// address or *Path field', () => {
  const url = 'https://firebasestorage.googleapis.com/v0/b/pp.appspot.com/o/organizations%2Fo1%2FuserProfiles%2Fu1%2Fprofile.jpg?alt=media&token=abc'
  assert.deepEqual(storagePathFromValue(url), { storagePath: 'organizations/o1/userProfiles/u1/profile.jpg', url })
  assert.deepEqual(storagePathFromValue('gs://pp.appspot.com/organizations/o1/a.pdf'), { storagePath: 'organizations/o1/a.pdf', url: '' })
  assert.deepEqual(storagePathFromValue('organizations/o1/tasks/t1/x.png', 'storagePath'), { storagePath: 'organizations/o1/tasks/t1/x.png', url: '' })
  assert.equal(storagePathFromValue('organizations/o1', 'name'), null)
  assert.equal(storagePathFromValue('https://example.com/a.png'), null)

  const refs = fileReferencesInDocument('organizations/o1/settings', 'healthSafety_projects_J1', {
    ramsDocuments: [{ fileURL: url, fileName: 'RAMS.pdf' }],
  })
  assert.deepEqual(refs, [
    {
      collectionPath: 'organizations/o1/settings',
      documentId: 'healthSafety_projects_J1',
      field: 'ramsDocuments[0].fileURL',
      name: 'profile.jpg',
      kind: 'profile_photo',
      storagePath: 'organizations/o1/userProfiles/u1/profile.jpg',
    },
  ])
})

// ─── Admin gate ──────────────────────────────────────────────────────────────

test('1.71.0: only the organisation\'s Super Admin may export', () => {
  const org = { id: 'o1', creatorUserId: 'founder' }
  // The creator, and a users document of this organisation flagged isSuperAdmin.
  assert.equal(canExportCompanyData({ id: 'founder', organizationId: 'o1' }, org), true)
  assert.equal(canExportCompanyData({ id: 'sa', isSuperAdmin: true, organizationId: 'o1' }, org), true)
  assert.equal(canExportCompanyData({ id: 'sa', isSuperAdmin: true, homeOrganizationId: 'o1', organizationId: 'o2' }, org), true)
  // Every other admin loses it (guardrail 3: before 1.71.0 any admin outside operative mode).
  assert.equal(canExportCompanyData({ id: 'a1', organizationId: 'o1', adminAccess: true } as never, org), false)
  assert.equal(canExportCompanyData({ id: 'a1', organizationId: 'o1', role: 'admin' } as never, org), false)
  // A Super Admin of another company working here is not this company's Super Admin.
  assert.equal(canExportCompanyData({ id: 'other', isSuperAdmin: true, organizationId: 'o2' }, org), false)
  assert.equal(canExportCompanyData({ id: 'founder', organizationId: 'o1', isActive: false }, org), false)
  assert.equal(canExportCompanyData({ id: 'founder' }, { id: '', creatorUserId: 'founder' }), false)
  assert.equal(canExportCompanyData(null, org), false)
})

test('1.72.0 review of #416: a download URL inside any text is replaced by its storage path in every file', () => {
  const note =
    'see https://firebasestorage.googleapis.com/v0/b/pp.appspot.com/o/organizations%2Fo1%2Ftasks%2FT1%2Fa.pdf?alt=media&token=T and ' +
    'https://storage.googleapis.com/pp.appspot.com/organizations/o1/tasks/T1/b.pdf?X-Goog-Signature=S for details'
  const entries = companyExportEntries({
    organizationId: 'o1',
    organization: { name: 'Acme Ltd', countryCode: 'GB' },
    documents: [
      { collectionPath: 'organizations/o1/tasks', collection: 'tasks', id: 'T1', data: { note, items: [{ comment: note }], meta: { inner: note } } },
    ],
    problems: [],
    includeNotifications: false,
    exportedAt: new Date('2026-07-01T13:00:00Z'),
    rulebookVersion: '1.72.0',
  })
  const all = Object.values(entries).join('\n')
  for (const leak of ['firebasestorage', 'token=', 'storage.googleapis.com', 'X-Goog-Signature']) assert.ok(!all.includes(leak), leak)
  const json = JSON.parse(entries['export.json'])
  assert.equal(
    json.collections['organizations/o1/tasks'].T1.note,
    'see organizations/o1/tasks/T1/a.pdf and organizations/o1/tasks/T1/b.pdf for details'
  )
})

// ─── The whole zip ───────────────────────────────────────────────────────────

test('the zip holds one CSV per area, files.csv, export.json and README.txt', () => {
  const photo = 'https://firebasestorage.googleapis.com/v0/b/b/o/organizations%2Fo1%2Fbranding%2Fcompany_logo%2Flogo.png?alt=media&token=t'
  const entries = companyExportEntries({
    organizationId: 'o1',
    organization: {
      name: 'Acme Ltd',
      countryCode: 'GB',
      currencyCode: 'GBP',
      companyLogoURL: photo,
      billing: { status: 'active', stripeCustomerId: 'cus_secret' },
    },
    documents: [
      { collectionPath: 'users', collection: 'users', id: 'U1', data: { firstName: 'Ann', pushTokens: ['tok-SECRET-1'], vatNumber: 'GB1' } },
      { collectionPath: 'organizations/o1/projects', collection: 'projects', id: 'P1', data: { name: 'Job, one' } },
      { collectionPath: 'organizations/o1/smallWorks', collection: 'smallWorks', id: 'S1', data: { name: 'Small' } },
      { collectionPath: 'organizations/o1/bookings', collection: 'bookings', id: 'B1', data: { date: timestamp('2026-11-03T00:00:00Z'), cost: 120 } },
      { collectionPath: 'organizations/o1/settings', collection: 'settings', id: 'timesheet_U1_1793750400', data: { userId: 'U1' } },
      { collectionPath: 'organizations/o1/notifications', collection: 'notifications', id: 'N1', data: { userId: 'U1' } },
    ],
    problems: [{ collectionPath: 'organizations/o1/payProfiles', message: 'permission denied by the security rules' }],
    includeNotifications: false,
    exportedAt: new Date('2026-07-01T13:00:00Z'),
    rulebookVersion: '1.21.1',
  })

  for (const spec of Object.values(EXPORT_FILES)) {
    if (spec.file === 'notifications.csv') assert.equal(entries[spec.file], undefined)
    else assert.ok(entries[spec.file]?.startsWith(CSV_BOM), spec.file)
  }
  const jobs = parseCsv(entries['jobs.csv'].slice(1))
  assert.deepEqual(jobs[0], ['documentId', 'collectionPath', 'organisationCurrency', 'jobCollection', 'name'])
  assert.deepEqual(jobs[1], ['P1', 'organizations/o1/projects', 'GBP', 'projects', 'Job, one'])
  assert.deepEqual(jobs[2], ['S1', 'organizations/o1/smallWorks', 'GBP', 'smallWorks', 'Small'])

  const bookings = parseCsv(entries['bookings.csv'].slice(1))
  assert.deepEqual(bookings[1], ['B1', 'organizations/o1/bookings', 'GBP', '120', '2026-11-03T00:00:00+00:00'])
  assert.equal(parseCsv(entries['timesheets.csv'].slice(1)).length, 2)

  const all = Object.values(entries).join('\n')
  assert.ok(!all.includes('tok-SECRET-1'), 'push token left out')
  assert.ok(!all.includes('GB1'), 'tax id left out')
  assert.ok(!all.includes('cus_secret'), 'Stripe id left out')

  const files = parseCsv(entries['files.csv'].slice(1))
  // 1.72.0 (owner decision 23 Nov, C): name, kind and storage path only; no download URL anywhere in the zip.
  assert.deepEqual(files[0], ['collectionPath', 'documentId', 'field', 'name', 'kind', 'storagePath'])
  assert.deepEqual(files[1], ['organizations', 'o1', 'companyLogoURL', 'logo.png', 'company_logo', 'organizations/o1/branding/company_logo/logo.png'])
  assert.ok(!all.includes('firebasestorage.googleapis.com'), 'no download URL in any file')
  assert.ok(!all.includes('token=t'), 'no download token in any file')

  const json = JSON.parse(entries['export.json'])
  assert.equal(json.exportedAt, '2026-07-01T14:00:00+01:00')
  assert.equal(json.collections['users'].U1.firstName, 'Ann')
  assert.equal(json.collections['organizations'].o1.name, 'Acme Ltd')
  assert.equal(json.collections['organizations/o1/notifications'], undefined)

  const readme = entries['README.txt']
  assert.match(readme, /Organisation: Acme Ltd \(o1\)/)
  assert.match(readme, /Rulebook version: 1\.21\.1/)
  assert.match(readme, /Wednesday 1 July 2026, 14:00:00 \(Europe\/London\)/)
  assert.match(readme, /NOT in this zip/)
  assert.match(readme, /payProfiles: permission denied/)

  const unzipped = unzipSync(companyExportZip(entries, new Date('2026-07-01T13:00:00Z')))
  assert.deepEqual(Object.keys(unzipped).sort(), Object.keys(entries).sort())
})

test('the zip file name uses the organisation slug and the organisation-zone day', () => {
  assert.equal(organizationSlug('Zoë & Sons Ltd.'), 'zoe-sons-ltd')
  assert.equal(organizationSlug('***'), 'company')
  assert.equal(companyExportFileName('Acme', new Date('2026-07-01T23:30:00Z'), LONDON), 'company-data-acme-2026-07-02.zip')
})

// ─── 1.71.0: data minimisation and own files ─────────────────────────────────

test('an anchored member from another company is exported with name and email, and with this company\'s own details of them', () => {
  const entries = companyExportEntries({
    organizationId: 'o1',
    organization: { name: 'Acme', countryCode: 'GB', members: { u1: 'admin', u2: 'manager' } },
    documents: [
      { collectionPath: 'users', collection: 'users', id: 'u1', data: { firstName: 'Ann', organizationId: 'o1', dayRate: 200, mobileNumber: '0111' } },
      { collectionPath: 'users', collection: 'users', id: 'u2', data: { firstName: 'Bob', email: 'b@x.com', organizationId: 'organizations/o2', dayRate: 300, mobileNumber: '0222', adminAccess: true } },
      { collectionPath: 'organizations/o1/memberDetails', collection: 'memberDetails', id: 'u2', data: { mobileNumber: '0333', annualLeaveDaysPerYear: 20 } },
    ],
    problems: [],
    includeNotifications: false,
    exportedAt: new Date('2026-11-23T10:00:00Z'),
    rulebookVersion: '1.71.0',
  })
  const json = JSON.parse(entries['export.json'])
  assert.deepEqual([json.collections.users.u1.dayRate, json.collections.users.u1.mobileNumber], [200, '0111'])
  assert.deepEqual(json.collections.users.u2, { firstName: 'Bob', email: 'b@x.com', homeOrganisationElsewhere: true })
  assert.ok(!entries['people.csv'].includes('300') && !JSON.stringify(entries).includes('0222'))
  assert.match(entries['member-details.csv'], /0333/)
  assert.ok(organizationCollectionReads({ includeNotifications: false }).some((read) => read.collection === 'memberDetails' && read.file === 'memberDetails'))
})

test('1.71.0: former people, report checks and material contacts have their own files', () => {
  assert.equal(fileForDocument('deletedPeople', 'x'), 'formerPeople')
  assert.equal(fileForDocument('reportChecks', 'x'), 'reportChecks')
  assert.equal(fileForDocument('materialContacts', 'x'), 'materialContacts')
  assert.ok(EXCLUDED_COLLECTIONS.worksListPicks)
  assert.equal(escapeCsvCell('\n=cmd'), `"'\n=cmd"`)
})

test('1.83.0: insurance & accreditations have their own file', () => {
  assert.equal(fileForDocument('orgCompliance', 'documents'), 'insuranceAccreditations')
})

test('1.168.0: a variation is listed once when two jobs differ only in the letter case of their id', async () => {
  const { runCompanyExport } = loadWithFakeFirestore<typeof import('./runCompanyExport')>('../companyExport/runCompanyExport.ts')
  const lower = '3f2b6c1e-1111-4222-8333-444455556666'
  const upper = lower.toUpperCase()
  resetFirestore({
    'organizations/o1': { name: 'Acme Ltd', countryCode: 'GB', creatorUserId: 'founder' },
    [`organizations/o1/projects/${lower}`]: { name: 'Web' },
    [`organizations/o1/projects/${upper}`]: { name: 'Older iPhone' },
    'organizations/o1/variations/V1': { parentId: lower, voNumber: 'VO-001' },
    'organizations/o1/variations/V2': { parentId: upper, voNumber: 'VO-002' },
  })
  refused.add('organizations/o1/variations')
  const result = await runCompanyExport({ db: {} as never, organizationId: 'o1', creatorUserId: 'founder', viewer: { id: 'founder', organizationId: 'o1' } as never, includeNotifications: false })
  assert.deepEqual(result.problems, [])
  const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
  const rows = parseCsv(new TextDecoder().decode(files['variations.csv'])).slice(1)
  assert.deepEqual(rows.map((row) => row[0]), ['V1', 'V2'])
})

test('37: the old copy of a job\'s health & safety is left out once it was moved, and stays in until then', async () => {
  const { runCompanyExport } = loadWithFakeFirestore<typeof import('./runCompanyExport')>('../companyExport/runCompanyExport.ts')
  const copy = (state: string) => ({ issues: [{ id: 'I1', talkId: 'T1', status: state }], signatures: [{ id: 'S1', issueId: 'I1', userId: 'ann', status: state }] })
  const start = {
    'organizations/o1': { name: 'Acme Ltd', countryCode: 'GB', creatorUserId: 'founder' },
    'organizations/o1/projects/J1': { name: 'Moved' },
    'organizations/o1/smallWorks/J2': { name: 'Not opened since' },
    'organizations/o1/projects/J1/healthSafety/data': { ...copy('pending'), movedToPhonesCopy: true },
    'organizations/o1/smallWorks/J2/healthSafety/data': copy('pending'),
    'organizations/o1/settings/healthSafety_projects_J1': copy('signed'),
    'organizations/o1/settings/general': { name: 'x' },
  }
  const run = async () => {
    const result = await runCompanyExport({ db: {} as never, organizationId: 'o1', creatorUserId: 'founder', viewer: { id: 'founder', organizationId: 'o1' } as never, includeNotifications: false })
    assert.deepEqual(result.problems, [])
    const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
    const read = (name: string) => parseCsv(new TextDecoder().decode(files[name])).slice(1).map((row) => `${row[1]}/${row[0]}`)
    return { healthSafety: read('health-safety.csv'), settings: read('settings.csv') }
  }
  resetFirestore(start)
  assert.deepEqual(await run(), {
    healthSafety: ['organizations/o1/smallWorks/J2/healthSafety/data', 'organizations/o1/settings/healthSafety_projects_J1'],
    settings: ['organizations/o1/settings/general'],
  })
  // A signature that never reached the phones' copy keeps the old copy in; one the phones hold too does not.
  const entry = { signatureRecords: { i1_ann: { issueId: 'I1', userId: 'ANN', status: 'signed' } } }
  const moved = 'organizations/o1/projects/J1/healthSafety/data'
  resetFirestore({ ...start, [moved]: { ...start[moved], ...entry } })
  assert.ok((await run()).healthSafety.includes(moved))
  resetFirestore({ ...start, [moved]: { ...start[moved], ...entry }, 'organizations/o1/settings/healthSafety_projects_J1': { ...copy('signed'), ...entry } })
  assert.ok(!(await run()).healthSafety.includes(moved))
  // Somebody opens J2 while the export runs, so it is moved then: `settings` is read after it, and nothing is missing.
  resetFirestore(start)
  const read = store.get.bind(store)
  store.get = (path: string) => {
    const found = read(path)
    if (path === 'organizations/o1/smallWorks/J2/healthSafety/data' && !found?.movedToPhonesCopy) {
      store.set(path, { ...found, movedToPhonesCopy: true })
      store.set('organizations/o1/settings/healthSafety_smallWorks_J2', copy('pending'))
    }
    return found
  }
  try {
    assert.ok((await run()).healthSafety.includes('organizations/o1/settings/healthSafety_smallWorks_J2'))
  } finally {
    store.get = read
  }
})

test('a member whose own record could not be read is under "Could not be read"; one the rules hide is not', async () => {
  const { runCompanyExport } = loadWithFakeFirestore<typeof import('./runCompanyExport')>('../companyExport/runCompanyExport.ts')
  resetFirestore({
    'organizations/o1': { name: 'Acme Ltd', countryCode: 'GB', creatorUserId: 'founder', members: { founder: 'admin', visitor: 'operative', hiddenOne: 'operative' } },
    'users/founder': { organizationId: 'o1' },
  })
  unreadable.add('users/visitor')
  hidden.add('users/hiddenOne')
  const result = await runCompanyExport({ db: {} as never, organizationId: 'o1', creatorUserId: 'founder', viewer: { id: 'founder', organizationId: 'o1' } as never, includeNotifications: false })
  assert.deepEqual(result.problems, [{ collectionPath: 'users/visitor', message: 'no connection users/visitor' }])
  const readme = new TextDecoder().decode(unzipSync(new Uint8Array(await result.blob.arrayBuffer()))['README.txt'])
  assert.match(readme, /Could not be read[\s\S]*- users\/visitor: no connection/)
  assert.doesNotMatch(readme, /hiddenOne/)
})
