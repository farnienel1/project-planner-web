/**
 * Rulebook 1.147.0: what web did at 1.146.0 (P79, P402–P405, P282, P285). `r1147Golden.json` was recorded before any
 * call site moved; `r1147Golden.test.ts` runs the same cases again and compares. A function that has since moved into
 * the rulebook is looked up there.
 */
import { mock } from 'node:test'
import type { MaterialSendRecord, ProjectMaterialLine } from '../../types/index'
import * as rulebook from '../canonical/index'
import * as sendList from '../materials/sendListLogic'
import * as people from '../staff/rulebookPeople'
import { EmailUnconfirmedError } from '../email/resendClient'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, writes } from './firestoreFake'

const NOW = Date.parse('2026-12-23T09:30:00Z')
type Call = (...args: never[]) => unknown
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null))
/** Web's own function while it had one, else the rulebook's. */
const pick = (own: object, name: string, moved = name) =>
  ((own as Record<string, unknown>)[name] ?? (rulebook as unknown as Record<string, unknown>)[moved]) as Call

export const ONE_OFFS: Array<[string, string, string?]> = [
  ['Pat Hall', 'pat@site.test'], ['  Pat Hall ', '  Pat@Site.TEST '], ['Pat', 'pat@site.test', ' 07700 900123 '],
  ['Pat', 'pat@site.test', '  '], ['', 'pat@site.test'], ['   ', 'pat@site.test'], ['Pat', ''], ['Pat', 'pat.site.test'],
  ['Pat', '@'], ['Pat', 'pat smith@x'], ['Ünal', 'ÜNAL@SITE.TEST'], ['Pat', '\tpat@site.test\n'],
]

export const QUANTITY_LINES = [
  { quantity: 2, unit: 'Drum', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm', quantityText: '2no 50m drums' },
  { quantity: 100, unit: 'Length', orderUnit: 'Metre', quantityText: '100m' },
  { quantity: 12.5, unit: 'Length', orderUnit: 'Metre', quantityText: '12.5m' },
  { quantity: 10, unit: 'Length', orderUnit: 'Length', contentAmount: 3, contentMeasure: 'm', quantityText: '10no 3m lengths' },
  { quantity: 4, unit: 'Length', orderUnit: 'Length', contentAmount: 150, contentMeasure: 'mm' },
  { quantity: 2, unit: 'Box', orderUnit: 'Box', contentAmount: 100, contentMeasure: 'pcs', quantityText: '2no boxes of 100' },
  { quantity: 4, unit: 'Number', orderUnit: 'Each', quantityText: '4no' },
  { quantity: 1, unit: 'Drum', orderUnit: 'Reel', contentAmount: 25, contentMeasure: 'm' },
  { quantity: 3, unit: 'Number' }, { quantity: 0, unit: 'Pallet', orderUnit: 'Pallet' }, { quantity: 3, unit: 'odd', orderUnit: 'odd' },
] as unknown as ProjectMaterialLine[]

export function sendListRecord() {
  const recipient = pick(sendList, 'parseOneOffRecipient')
  const quantity = pick(sendList, 'materialSendQuantityFields', 'materialSendLineQuantityFields')
  return plain({
    oneOffs: Object.fromEntries(ONE_OFFS.map((args) => [JSON.stringify(args), recipient(...(args as unknown as never[]))])),
    quantities: QUANTITY_LINES.map((line) => quantity(line as never)),
    unconfirmed: new EmailUnconfirmedError().message,
  })
}

const LINE = {
  id: 'M1', projectId: 'P1', material: 'Cable', quantity: 2, unit: 'Drum', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm',
  quantityText: '2no 50m drums', addedBy: 'Pat', addedByUserId: 'u1', date: new Date(NOW), dayKey: '2026-12-23', status: 'draft',
} as unknown as ProjectMaterialLine
const SEND = {
  id: 'S1', projectId: 'P1', requestType: 'order', sentAt: new Date(NOW), materialsDate: new Date('2026-12-24T00:00:00Z'),
  deliveryRequiredAt: new Date('2026-12-24T08:00:00Z'), sentBy: ' Pat Hall ',
  recipients: [{ name: 'Sam', email: ' Sam@W.test ', wholesalerName: 'W Ltd' }, { name: 'None', email: ' ' }],
  lines: [
    { materialId: 'M1', name: 'Cable', quantity: 2, unit: 'Drum', brand: 'Custom', productCode: ' C1 ', lengthDisplay: '50 m', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm', quantityText: '2no 50m drums' },
    { materialId: 'M2', name: 'Clips', quantity: 4, unit: 'Number', orderUnit: 'Each' },
    { materialId: '', name: 'No id', quantity: 1, unit: 'Number' },
  ],
} as unknown as MaterialSendRecord

export async function sendWritesRecord() {
  const { useMaterialProjectStore: store } = loadWithFakeFirestore<typeof import('../stores/materialProjectStore.ts')>('../stores/materialProjectStore.ts')
  const out: Record<string, unknown> = {}
  const record = async (name: string, work: () => Promise<unknown>) => {
    resetFirestore({ 'organizations/org/materials/M1': {}, 'organizations/org/materials/M2': {}, 'organizations/org/materials/M3': {} })
    signInAs('u1')
    store.setState({
      sendRecords: [],
      materials: [LINE, { ...LINE, id: 'M2', status: 'ordered' }, { ...LINE, id: 'M3', status: 'Sent for Quote' }],
    } as never)
    mock.timers.enable({ apis: ['Date'], now: NOW })
    try {
      await work()
    } finally {
      mock.timers.reset()
    }
    const { materials, sendRecords } = store.getState()
    out[name] = plain({ writes, materials: materials.map(({ id, status, lastSentAt, lastSentRequestType }) => ({ id, status, lastSentAt, lastSentRequestType })), sendRecords })
  }
  await record('an order', () => store.getState().saveSendRecord('org', SEND))
  await record('a quote leaves the delivery time out', () => store.getState().saveSendRecord('org', { ...SEND, requestType: 'quote' }))
  await record('no materials day', () => store.getState().saveSendRecord('org', { ...SEND, id: '', materialsDate: undefined, deliveryRequiredAt: undefined }))
  // The status is worked out from the request type; at 1.146.0 the caller passed both.
  const send = store.getState().updateMaterialWorkflowStatuses as unknown as (...args: unknown[]) => Promise<void>
  for (const type of ['order', 'quote'] as const) {
    const status = send.length === 4 ? [type === 'order' ? 'ordered' : 'sentForQuote'] : []
    await record(`sent as ${type}`, () => send('org', ['M1', 'M2', 'M3', 'gone'], ...status, type))
  }
  return out
}

export const SUPER_ADMIN_TARGETS = [
  { id: 'founder', email: 'f@x.test', role: 'admin', organizationId: 'org' }, { id: 'FOUNDER', role: 'manager', organizationId: 'org' },
  { id: 'a', role: 'admin', isSuperAdmin: true, organizationId: 'org' }, { id: 'a', role: 'admin', isSuperAdmin: true, organizationId: 'other' },
  { id: 'a', role: 'admin', isSuperAdmin: false, organizationId: 'org', permissions: { adminAccess: true } },
  { id: 'b', role: 'manager', organizationId: 'org', formerUserIds: ['founder'] }, { id: 'c', role: 'operative', organizationId: 'org' }, null,
]
export function superAdminRecord() {
  const own = (people as Record<string, unknown>).subjectIsSuperAdmin as undefined | ((user: unknown, org: unknown) => boolean)
  const answer = (user: unknown, org: { id: string; creatorUserId?: string } | null) =>
    own ? own(user, org) : rulebook.editUserAccess(null, user as never, { creatorUserId: org?.creatorUserId }).targetIsSuperAdmin
  return SUPER_ADMIN_TARGETS.map((user) => [
    answer(user, { id: 'org', creatorUserId: 'founder' }), answer(user, { id: 'org' }), answer(user, null),
  ])
}

export function inviteRecord() {
  const levels = ['admin', 'manager', 'operative', null, undefined]
  const trades = [{}, { tradeTypePreset: 'Plumber' }, { tradeTypePreset: 'Other' }, { tradeTypePreset: 'Other', tradeTypeCustom: 'Hoist' }]
  return plain(levels.map((level) => trades.map((trade) =>
    rulebook.inviteDetailsError({ firstName: 'A', surname: 'B', email: 'a@b.com', level, ...trade } as never))))
}

export async function goldenRecord() {
  return { sendList: sendListRecord(), sendWrites: await sendWritesRecord(), superAdmin: superAdminRecord(), invite: inviteRecord(), stamp: plain(new FakeTimestamp(NOW)) }
}
