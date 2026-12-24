/** Contract samples for P673, P674 (`qualificationLibrary.ts`), P691 and P692 (`materialLines.ts`). */
import { materialCatalogueCounts, materialDraftSend } from './materialLines'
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
  add('materialDraftSend', 'every line of the day on screen, ordered ones too', { lines, selectedDayKey: '2026-12-14' }, materialDraftSend)
  add('materialDraftSend', 'a day with nothing still shows it', { lines, selectedDayKey: '2026-12-15' }, materialDraftSend)
  add('materialDraftSend', 'no drafts', { lines: [lines[0]], selectedDayKey: '2026-12-14' }, materialDraftSend)
  return out
}
