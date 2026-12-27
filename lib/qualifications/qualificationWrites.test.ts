import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { sharedDocumentPayWrite } from '../canonical/payProfile.ts'
import { serializeOperative } from '../ios-parity/converters.ts'
import { operativeRecordForUser, qualificationRowPlanForUser } from '../operatives/operativeRosterUtils.ts'
import { emailClaimsHere, emailsGivenHere, holdStaffHere } from '../staff/statusHere.ts'
import type { Operative, User } from '../../types/index.ts'
import { newQualificationRow } from './newQualificationRow.ts'
import { qualificationTemplateFirestoreFields } from './orgQualificationStorage.ts'

/** The website's own write before the rule moved into the rulebook (P673). */
function oldTemplateFields(input: Omit<Parameters<typeof qualificationTemplateFirestoreFields>[0], 'id'>): Record<string, unknown> {
  const now = input.updatedAt || new Date()
  const createdAt = input.createdAt || now
  const fields: Record<string, unknown> = {
    name: input.name.trim(),
    hasEndDate: input.hasEndDate === true,
    createdAt: Timestamp.fromDate(createdAt),
    updatedAt: Timestamp.fromDate(now),
  }
  if (input.endDate) fields.endDate = Timestamp.fromDate(input.endDate)
  if (input.code?.trim()) fields.code = input.code.trim()
  if (input.section?.trim()) fields.section = input.section.trim()
  if (input.subsection?.trim()) fields.subsection = input.subsection.trim()
  if (input.awardingBody?.trim()) fields.awardingBody = input.awardingBody.trim()
  if (input.level != null && Number.isFinite(input.level)) fields.level = input.level
  if (input.renewYears != null && Number.isFinite(input.renewYears)) fields.renewYears = input.renewYears
  if (input.renewalType?.trim()) fields.renewalType = input.renewalType.trim()
  if (input.status?.trim()) fields.status = input.status.trim()
  if (input.notes?.trim()) fields.notes = input.notes.trim()
  return fields
}

test('P673: adding, renaming and seeding a library entry store what they stored before', () => {
  const updatedAt = new Date('2026-12-24T09:00:00.123Z')
  const words = [undefined, '', '  ', ' Electrical ']
  for (const word of words)
    for (const number of [undefined, null, 0, 2.5, Number.NaN])
      for (const createdAt of [undefined, new Date(0), new Date('2026-01-05T10:00:00Z')])
        for (const endDate of [undefined, null, new Date('2027-01-05T00:00:00Z')])
          for (const hasEndDate of [undefined, false, true]) {
            const input = {
              name: ' ECS Card ', hasEndDate, createdAt, updatedAt, endDate, code: word, section: word, subsection: word, awardingBody: word,
              level: number, renewYears: number, renewalType: word, status: word, notes: word,
            }
            assert.deepEqual(qualificationTemplateFirestoreFields({ id: 'EL-1', ...input }), oldTemplateFields(input))
          }
})

test('P674: the first qualifications save makes the same new row as before', () => {
  const savedAt = Date.now()
  const plain = (row: Record<string, unknown>) => {
    const { updatedAt, ...rest } = row
    assert.ok((updatedAt as Timestamp).toMillis() >= savedAt)
    return rest
  }
  const base = { id: 'u-cal', firstName: ' Cal ', surname: 'Cole', email: ' cal@site.test ', role: 'manager', permissions: {}, organizationId: 'org-1' }
  const pays = [
    {}, { payBasis: 'day', dayRate: 180 }, { payBasis: 'hourly', hourlyRate: 21.5 }, { payBasis: 'hourly', hourlyRate: 21.5, dayRate: 180 },
    { payBasis: 'day' }, { dayRate: 180 }, { hourlyRate: 21.5 }, { dayRate: 0, hourlyRate: 0 },
  ]
  const others = [
    {}, { mobileNumber: ' 07700 900001 ', isActive: false, tradeTypePreset: 'Other', tradeTypeCustom: ' Rigger ' },
    { surname: '', isActive: true, createdAt: new Date('2026-02-03T10:00:00Z') },
  ]
  for (const pay of pays)
    for (const other of others)
      for (const privatePay of [false, true])
        for (const currencyCode of ['GBP', 'EUR', '']) {
          const draft = operativeRecordForUser({ ...base, ...pay, ...other } as unknown as User, [])!
          const row: Operative = {
            ...draft,
            organizationId: 'org-1',
            qualifications: [{ id: 'q1', name: 'CSCS', hasEndDate: true, createdAt: new Date(5), updatedAt: new Date(6) }],
            qualificationExpiryDates: { q1: new Date('2027-01-01T00:00:00Z') },
            qualificationCertificateURLs: { q1: 'https://files.test/q1.pdf' },
            updatedAt: new Date(),
          }
          const payload = serializeOperative({ ...row, organizationId: 'org-1' }, { currencyCode })
          const before = sharedDocumentPayWrite(payload, { privatePay })
          assert.deepEqual(plain(newQualificationRow(row, payload, { organizationId: 'org-1', currencyCode, privatePay })), plain(before))
        }
})

test('P796: the first qualifications save for somebody of another company takes neither the pay nor the status of their account', () => {
  const base = { id: 'u-cal', firstName: 'Cal', surname: 'Cole', email: 'cal@site.test', role: 'manager', permissions: {}, payBasis: 'day', dayRate: 180, isActive: false }
  const newRow = (company: Partial<User>, open: string | undefined, privatePay: boolean) => {
    const draft = operativeRecordForUser({ ...base, ...company } as unknown as User, [], open)!
    const payload = serializeOperative({ ...draft, organizationId: 'org-1' }, { currencyCode: 'GBP' })
    const { isActive, payBasis, dayRate, hourlyRate } = newQualificationRow({ ...draft, organizationId: 'org-1' }, payload, { organizationId: 'org-1', currencyCode: 'GBP', privatePay })
    return [isActive, payBasis, dayRate, hourlyRate]
  }
  for (const company of [{ organizationId: 'org-9' }, { organizationId: 'org-1', homeOrganizationId: 'organizations/org-9' }]) {
    assert.deepEqual(newRow(company, 'org-1', false), [true, undefined, 0, 0])
    assert.deepEqual(newRow(company, 'org-1', true), [true, undefined, undefined, undefined])
    assert.deepEqual(newRow(company, undefined, false), [false, 'day', 180, 0], 'no company given: as before')
  }
  for (const company of [{ organizationId: 'ORG-1' }, { organizationId: '' }]) assert.deepEqual(newRow(company, 'org-1', false), [false, 'day', 180, 0], 'as before')
})

test('P674: a listed row deleted elsewhere while its editor was open still goes back as it was', () => {
  for (const email of ['ann@site.test', ''])
    for (const privatePay of [false, true]) {
      const row = {
        id: 'OP-1', organizationId: 'org-1', firstName: 'Ann', lastName: 'Lee', email, phone: '07700', notes: ' Keys to unit 4 ', isActive: false,
        skills: [{ id: 's1', name: 'Rigging' }], qualifications: [], qualificationExpiryDates: {}, qualificationCertificateURLs: {},
        payBasis: 'day', dayRate: 200, startDate: new Date('2020-05-01T00:00:00Z'), createdAt: new Date('2020-04-01T00:00:00Z'), updatedAt: new Date(),
      } as unknown as Operative
      const payload = serializeOperative({ ...row, organizationId: 'org-1' }, { currencyCode: 'GBP' })
      const written = newQualificationRow(row, payload, { organizationId: 'org-1', currencyCode: 'GBP', privatePay })
      assert.deepEqual({ ...written, updatedAt: null }, { ...sharedDocumentPayWrite(payload, { privatePay }), updatedAt: null })
    }
})

test('the first save of a manager with Operatives whose own company is another one leaves pay out, which the security rules refuse from them', () => {
  const store = readFileSync(new URL('../stores/operativeStore.ts', import.meta.url), 'utf8')
  assert.match(store, /privatePay: privatePayFor\(organizationId\) \|\| isVisitingOperativesManager\(useAuthStore\.getState\(\)\.user\)/)
})

test('P674: whose row the qualifications are kept on, as before', () => {
  const row = (id: string, email: string) => ({ id, email, firstName: 'A', lastName: 'B', qualifications: [], isActive: true }) as unknown as Operative
  const user = (id: string, email: string) => ({ id, email, firstName: 'Cal', surname: 'Cole', permissions: {} }) as unknown as User
  const rows = [row('OP-1', 'ann@site.test'), row('u-ben', 'old@site.test')]
  assert.equal(operativeRecordForUser(user('u-ann', 'ANN@site.test'), rows), rows[0])
  assert.equal(operativeRecordForUser(user('u-ben', 'ben@site.test'), rows), rows[1])
  assert.equal(operativeRecordForUser(user('U-BEN', ''), rows), rows[1])
  assert.equal(operativeRecordForUser(user('u-cal', 'cal@site.test'), rows)?.id, 'u-cal')
  assert.equal(operativeRecordForUser(user('u-cal', ''), rows), undefined, 'nobody without an email gets one')
  // 1.184.0: with the company's users documents, the row under an old login opens, and a colleague's does not.
  const sam = { ...user('u-sam', 'sam@site.test'), firstName: 'Sam', formerUserIds: ['u-ben'] } as User
  assert.equal(operativeRecordForUser(sam, rows, 'org-1', [sam]), rows[1])
  const shared = { ...user('u-sam', 'ann@site.test'), firstName: 'Sam' } as User
  const linked = [{ ...rows[0], linkedUserId: 'u-ann' } as Operative]
  assert.equal(operativeRecordForUser(shared, linked, 'org-1', [shared, user('u-ann', 'ann@site.test')]), undefined)
  assert.match(qualificationRowPlanForUser(shared, linked, [shared, user('u-ann', 'ann@site.test')]).message ?? '', /belongs to somebody else/)
  assert.equal(operativeRecordForUser(user('u-ann', 'ann@site.test'), linked, 'org-1', [shared, user('u-ann', 'ann@site.test')]), linked[0])
  // 1.199.0: with the company's email claims, the row on the email it gave them; no draft of a second one.
  const visitor = user('u-ann', 'ann@home.test')
  assert.equal(operativeRecordForUser(visitor, rows, 'org-1', [visitor])?.id, 'u-ann')
  assert.equal(operativeRecordForUser(visitor, rows, 'org-1', [visitor], { 'ann@site.test': 'u-ann' }), rows[0])
  assert.equal(qualificationRowPlanForUser(visitor, rows, [visitor], 'manager', { 'ann@site.test': 'u-ann' }).rowId, 'OP-1')
})

test('1.184.0: Edit user and My qualifications ask with every users document and (1.199.0) every email claim of the company, and say why there is no row', () => {
  for (const [path, roster] of [['../../components/users/PersonQualificationsSection.tsx', 'rosterDocs'], ['../../components/qualifications/QualificationsScreen.tsx', 'rosterDocuments']]) {
    const page = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.match(page, new RegExp(`operativeRecordForUser\\(\\w+, operatives, organization\\?\\.id, ${roster}, emailClaimsHere\\(organization\\?\\.id\\)\\)`), path)
    // 1.188.0: My qualifications also gives the viewer's level, so an operative reads that an admin has to link them.
    assert.match(page, new RegExp(`qualificationRowPlanForUser\\(\\w+, operatives, ${roster}, (permissionLevelOf\\(user\\)|null), emailClaimsHere\\(organization\\?\\.id\\)\\)`), path)
    assert.match(page, /notLinkedMessage=\{linked\w* \? null : /, path)
  }
  // The section is the one both edit pages show.
  for (const path of ['../../components/users/EditUserProfile.tsx', '../../components/users/EditOperativeHere.tsx']) {
    assert.match(readFileSync(new URL(path, import.meta.url), 'utf8'), /<PersonQualificationsSection person=\{/, path)
  }
})

test('1.199.0: the claims are those of the open company, and the profile and the check before a new row read them too', () => {
  const emailClaims = { 'ann@site.test': 'U-Ann', 'ben@site.test': 'u-ben' }
  assert.equal(emailClaimsHere('org-1'), null, 'the people list was not read yet')
  holdStaffHere({ organizationId: 'org-1', rows: [], users: [], emailClaims })
  assert.equal(emailClaimsHere('org-1'), emailClaims)
  assert.deepEqual([emailClaimsHere('org-2'), emailClaimsHere(null)], [null, null])
  assert.deepEqual([emailsGivenHere('org-1', 'u-ann'), emailsGivenHere('org-2', 'u-ann')], [['ann@site.test'], []])
  holdStaffHere({ organizationId: 'org-1', rows: [], users: [], emailClaims: null })
  assert.deepEqual([emailClaimsHere('org-1'), emailsGivenHere('org-1', 'u-ann')], [null, []], 'the claims could not be read')

  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const store = read('../stores/operativeStore.ts')
  const check = store.slice(store.indexOf('async function refuseDuplicateOperativeRow'), store.indexOf('export const useOperativeStore'))
  assert.match(check, /operativeRowDuplicateOf\(\{\s*\.\.\.context,\s*draft: \{ id: operative\.id \|\| null, email: operative\.email \},\s*companyEmailClaims: emailClaimsHere\(organizationId\),\s*\}\)/)
  assert.equal(store.match(/operativeRowDuplicateOf\(/g)?.length, 1)
  assert.match(read('../../components/users/UserProfileSummary.tsx'), /personQualificationRows\(\{[^}]*\},\s*operatives,\s*roster: rosterDocuments,\s*emailClaims: emailClaimsHere\(organization\?\.id\),/)
})
