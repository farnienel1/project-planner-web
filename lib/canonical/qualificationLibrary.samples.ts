/** Contract samples for P673, P674 (`qualificationLibrary.ts`), P691 and P692 (`materialLines.ts`). */
import { operativeRowDuplicateOf } from './bookingPersonId'
import { materialCatalogueCounts, materialDraftSend } from './materialLines'
import { operativeRowsForPerson } from './operativeQualifications'
import { operativeRowRateFields, qualificationLibraryWrite, qualificationNameCheck, qualificationRowCreateDocument, qualificationRowPlan } from './qualificationLibrary'

type SampleCase = { function: string; name: string; input: unknown; expected: unknown }

export function qualificationLibraryCases(): SampleCase[] {
  const out: SampleCase[] = []
  const add = <I>(fn: string, name: string, input: I, run: (value: I) => unknown) =>
    out.push({ function: fn, name, input, expected: JSON.parse(JSON.stringify(run(input))) })
  const library = [{ id: 'EL-ECS-IE', name: 'ECS Gold Card' }, { id: 'Q1', name: 'First aid' }]
  const nowMs = Date.UTC(2026, 11, 24, 9)

  add('qualificationNameCheck', 'a new name', { name: ' SMSTS ', library, renamingId: null }, qualificationNameCheck)
  add('qualificationNameCheck', 'taken, whatever the capitals and spaces', { name: ' first AID ', library, renamingId: null }, qualificationNameCheck)
  add('qualificationNameCheck', 'blank', { name: '  ', library, renamingId: null }, qualificationNameCheck)
  add('qualificationNameCheck', 'a rename that changes only the capitals', { name: 'First Aid', library, renamingId: 'Q1' }, qualificationNameCheck)
  add('qualificationNameCheck', 'a rename that changes nothing', { name: 'First aid ', library, renamingId: 'Q1' }, qualificationNameCheck)
  add('qualificationNameCheck', "a rename to another entry's name", { name: 'ecs gold card', library, renamingId: 'Q1' }, qualificationNameCheck)

  const stored = {
    hasEndDate: false, endDateMs: null, createdAtMs: Date.UTC(2026, 0, 5), code: 'EL-ECS-IE', section: 'Electrical', subsection: 'Cards',
    awardingBody: 'JIB', level: 3, renewYears: 3, renewalType: 'Required', status: 'Current', notes: null,
  }
  add('qualificationLibraryWrite', 'a new entry', { documentId: '3F2504E0-4F89-41D3-9A0C-0305E82C3301', name: ' SMSTS ', stored: null, nowMs }, qualificationLibraryWrite)
  add('qualificationLibraryWrite', 'a rename keeps everything the entry has', { documentId: 'EL-ECS-IE', name: 'ECS Card', stored, nowMs }, qualificationLibraryWrite)
  add('qualificationLibraryWrite', 'refused with no name', { documentId: 'Q1', name: ' ', stored: null, nowMs }, qualificationLibraryWrite)

  const operatives = [{ id: 'OP-1', email: 'Ann@site.test' }, { id: 'u-ben', email: 'old@site.test' }]
  const plan = { viewerLevel: 'admin' as const, operatives, listLoaded: true }
  add('qualificationRowPlan', 'the row on their email', { person: { id: 'u-ann', email: 'ann@site.test ' }, ...plan }, qualificationRowPlan)
  add('qualificationRowPlan', 'a row whose id is theirs', { person: { id: 'u-ben', email: 'ben@site.test' }, ...plan }, qualificationRowPlan)
  add('qualificationRowPlan', 'none: their users id is the new row', { person: { id: 'u-cal', email: 'cal@site.test' }, ...plan }, qualificationRowPlan)
  add('qualificationRowPlan', 'none, seen by an operative', { person: { id: 'u-cal', email: 'cal@site.test' }, ...plan, viewerLevel: 'operative' as const }, qualificationRowPlan)
  add('qualificationRowPlan', 'the list has not loaded', { person: { id: 'u-cal', email: 'cal@site.test' }, ...plan, operatives: [], listLoaded: false }, qualificationRowPlan)
  add('qualificationRowPlan', 'no email', { person: { id: 'u-cal', email: '' }, ...plan }, qualificationRowPlan)

  // 1.184.0: the company's users documents beside the rows.
  const account = (id: string, email: string, firstName: string, surname: string, more: object = {}) => ({ id, email, firstName, surname, ...more })
  const ann = account('u-ann', 'ann@site.test', 'Ann', 'Lee', { formerUserIds: ['u-ann-old'] })
  const samOnAnns = account('u-sam', 'ann@site.test', 'Sam', 'Reed')
  const whose = (name: string, rows: Array<{ id: string; email: string; linkedUserId?: string; firstName?: string; lastName?: string }>, users: Array<ReturnType<typeof account>>, person: { id: string; email: string } = { id: 'u-ann', email: 'ann@site.test' }) =>
    add('qualificationRowPlan', name, { person, viewerLevel: 'admin' as const, operatives: rows, users, listLoaded: true }, qualificationRowPlan)
  whose('a row linked to them, on another email', [{ id: 'OP-1', email: 'old@site.test', linkedUserId: 'U-ANN' }], [ann])
  whose('a row stored under their old login', [{ id: 'u-ann-old', email: 'old@site.test' }], [ann])
  whose('a row on the email of their old login', [{ id: 'OP-1', email: 'old@site.test' }], [ann, account('u-ann-old', 'old@site.test', 'Ann', 'Lee')])
  whose('that email is a colleague’s now', [{ id: 'OP-1', email: 'old@site.test' }], [ann, account('u-ann-old', 'old@site.test', 'Ann', 'Lee'), account('u-sam', 'old@site.test', 'Sam', 'Reed')])
  whose('a shared email, the row is linked to the colleague', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-sam' }], [ann, samOnAnns])
  whose('a shared email, the colleague opens their own row', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-sam' }], [ann, samOnAnns], { id: 'u-sam', email: 'ann@site.test' })
  whose('a shared email, each has a row', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-sam' }, { id: 'OP-2', email: 'ann@site.test', linkedUserId: 'u-ann' }], [ann, samOnAnns])
  whose('a shared email, the other account never joined', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-anne' }], [ann, account('u-anne', 'ann@site.test', 'Anne', 'Lee', { passwordSet: false })])
  whose('a shared email, the other account is inactive', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-anne' }], [ann, account('u-anne', 'ann@site.test', 'Anne', 'Lee', { isActive: false })])
  whose('the row on the email of their old login is somebody else’s', [{ id: 'OP-1', email: 'old@site.test', firstName: 'Bob', lastName: 'Cole' }], [ann, account('u-ann-old', 'old@site.test', 'Ann', 'Lee')])
  whose('a link to nobody known', [{ id: 'OP-1', email: 'ann@site.test', linkedUserId: 'u-gone' }], [ann])
  // 1.199.0: the company's email claims beside them.
  const given = (name: string, emailClaims: Record<string, string>, more: { linkedUserId?: string } = {}, viewerLevel: 'admin' | 'operative' = 'admin') =>
    add(
      'qualificationRowPlan',
      `1.199.0: ${name}`,
      { person: { id: 'u-ann', email: 'ann@site.test' }, viewerLevel, operatives: [{ id: 'OP-1', email: ' Ann@here.test', ...more }], users: [ann], emailClaims, listLoaded: true },
      qualificationRowPlan
    )
  given('a row on the email this company gave them', { 'ann@here.test': 'U-ANN' })
  given('that email is a colleague’s', { 'ann@here.test': 'u-sam' })
  given('that row is linked to somebody else', { 'ann@here.test': 'u-ann' }, { linkedUserId: 'u-gone' })
  given('an operative is still sent to an admin', { 'ann@here.test': 'u-ann' }, {}, 'operative')
  for (const emailClaims of [null, { 'ann@here.test': 'u-ann' }])
    add(
      'operativeRowsForPerson',
      emailClaims ? '1.199.0: and the row on the email this company gave them' : 'the row on the email of their account',
      { person: { id: 'u-ann', email: 'ann@site.test' }, operatives: [{ id: 'OP-1', email: 'ann@here.test' }, { id: 'OP-2', email: 'ann@site.test' }], roster: [ann], emailClaims },
      operativeRowsForPerson
    )
  whose('a colleague of the same name is not them', [{ id: 'OP-1', email: 'lee@site.test', linkedUserId: 'u-lee' }], [ann, account('u-lee', 'lee@site.test', 'Ann', 'Lee')])

  const document = ({ id, ...data }: { id: string }) => ({ id, data: { organizationId: 'org-1', passwordSet: true, ...data } })
  const again = (name: string, rows: Array<{ id: string; email: string; linkedUserId?: string; isActive?: boolean }>, users: Array<ReturnType<typeof account>>, more: object = {}) =>
    add(
      'operativeRowDuplicateOf',
      name,
      { organizationId: 'org-1', operatives: rows.map(document), users: users.map(document), matchUsersByEmail: true, draft: { id: 'u-ann', email: 'ann@site.test' }, ...more },
      operativeRowDuplicateOf
    )
  again('1.184.0: they have a row under their old login', [{ id: 'u-ann-old', email: 'old@site.test' }], [ann])
  again('1.184.0: they have a row on the email of their old login', [{ id: 'OP-1', email: 'old@site.test' }], [ann, account('u-ann-old', 'old@site.test', 'Ann', 'Lee')])
  again('1.184.0: a row of a colleague with the same name is no reason to refuse', [{ id: 'OP-1', email: 'lee@site.test', linkedUserId: 'u-lee' }], [ann, account('u-lee', 'lee@site.test', 'Ann', 'Lee')])
  const companyEmailClaims = { 'ann@here.test': 'u-ann' }
  again('1.199.0: they have a row on the email this company gave them', [{ id: 'OP-1', email: 'ann@here.test' }], [ann], { companyEmailClaims })
  again('1.199.0: the email this company gave them is typed', [{ id: 'OP-1', email: 'ann@site.test' }], [ann], { companyEmailClaims, draft: { id: 'OP-2', email: 'Ann@here.test' } })
  again('1.199.0: the account’s own email is typed, their own company is another one', [{ id: 'OP-1', email: 'ann@here.test' }], [{ ...ann, organizationId: 'org-2' } as typeof ann], { companyEmailClaims, draft: { id: 'OP-2', email: 'ann@site.test' } })
  again('1.184.0: an old row that is switched off never blocks', [{ id: 'u-ann-old', email: 'old@site.test', isActive: false }], [ann])

  const person = {
    id: 'u-cal', email: 'cal@site.test', firstName: 'Cal', surname: 'Cole', mobileNumber: null, payBasis: 'day', dayRate: 180, hourlyRate: null,
    isActive: true, tradeTypePreset: 'Electrician', tradeTypeCustom: null, createdAtMs: Date.UTC(2026, 1, 3, 10),
  }
  add('qualificationRowCreateDocument', 'pay on the row', { person, organizationId: 'org-1', currencyCode: 'GBP', privatePay: false, nowMs }, qualificationRowCreateDocument)
  add('qualificationRowCreateDocument', 'private pay: no pay on the row', { person, organizationId: 'org-1', currencyCode: 'EUR', privatePay: true, nowMs }, qualificationRowCreateDocument)
  add('operativeRowRateFields', 'an hourly rate', { payBasis: 'hourly', hourlyRate: 21.5, dayRate: null }, operativeRowRateFields)
  add('operativeRowRateFields', 'no rate', {}, operativeRowRateFields)

  const items = [
    { brand: 'Hager', category: 'Electrical', createdAtMs: Date.UTC(2026, 6, 14, 23, 30) },
    { brand: 'hager', category: 'Electrical', createdAtMs: Date.UTC(2026, 6, 14, 22, 30) },
    { brand: 'Custom', category: null, createdAtMs: null },
  ]
  const counts = (input: { items: typeof items; options: { nowMs: number; timeZone: string } }) => materialCatalogueCounts(input.items, input.options)
  for (const [name, timeZone] of [['half past midnight in London is today', 'Europe/London'], ['the same moment in New York is yesterday evening', 'America/New_York']] as const) {
    const input = { items, options: { nowMs: Date.UTC(2026, 6, 15, 8), timeZone } }
    out.push({ function: 'materialCatalogueCounts', name, input: null, args: [input.items, input.options], expected: counts(input) } as SampleCase)
  }

  const lines = [{ id: 'M1', dayKey: '2026-12-14', status: 'ordered' }, { id: 'M2', dayKey: '2026-12-14', status: 'draft' }, { id: 'M3', dayKey: '2026-12-16', status: 'draft' }]
  add('materialDraftSend', 'the day on screen, only its drafts', { lines, selectedDayKey: '2026-12-14' }, materialDraftSend)
  add('materialDraftSend', 'the nearest day with a draft, the earlier of two', { lines, selectedDayKey: '2026-12-15' }, materialDraftSend)
  add('materialDraftSend', 'no day chosen: the first with a draft', { lines, selectedDayKey: null }, materialDraftSend)
  add('materialDraftSend', 'no drafts', { lines: [lines[0]], selectedDayKey: '2026-12-14' }, materialDraftSend)
  return out
}
