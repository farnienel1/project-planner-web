/**
 * Rulebook 1.158.0 (Clients and Job types, P561 to P568, and P591): the cases web is recorded on. `clientsGolden.json`
 * holds what web did at 1.150.0, recorded before any call site moved (the recovered names and the variation name came
 * from web's own functions, since deleted); `clientsGolden.test.ts` runs the same cases and lists every difference.
 */
import { mock } from 'node:test'
import type { Client, User } from '../../types/index'
import { jobTypesRecoveredFromJobs, variationParentName } from '../canonical/index'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, writes } from './firestoreFake'

const NOW = Date.parse('2026-12-23T09:30:00Z')
const ORG = 'ORG-1'
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null))

/** What `ClientsScreen` and the project form's "add client" pass to `createClient`. */
export const CREATES: Record<string, { name: string; email?: string; phone?: string; contactPerson?: string; address?: string }> = {
  'every field': { name: '  Acme Ltd ', email: ' office@acme.test ', phone: ' 020 7946 0000 ' },
  'a name only (the project form)': { name: 'Beta', email: undefined, phone: undefined },
  'contact and address given': { name: 'Gamma', contactPerson: ' Jo ', address: ' 1 High St ' },
}

export const STORED = {
  id: 'C1', name: 'Acme Ltd', contactPerson: 'Jo Park', email: 'office@acme.test', phone: '020', address: '1 High St', organizationId: ORG,
  createdAt: new FakeTimestamp(NOW - 86_400_000), updatedAt: new FakeTimestamp(NOW - 3_600_000),
}

/** The boxes `ClientsScreen` passes to `updateClient`. At 1.150.0 it passed an emptied box as undefined. */
export const EDITS: Record<string, Record<string, string | undefined>> = {
  'nothing changed': { name: 'Acme Ltd', email: 'office@acme.test', phone: '020' },
  'only spaces added': { name: ' Acme Ltd ', email: ' office@acme.test', phone: '020 ' },
  'the name': { name: 'Acme Group', email: 'office@acme.test', phone: '020' },
  'the email emptied': { name: 'Acme Ltd', email: '', phone: '020' },
  'every field': { name: 'Zed', email: 'z@z.test', phone: '1' },
}

/** A stored client as the store holds it. */
const onScreen = (client: typeof STORED) => ({ ...client, createdAt: client.createdAt.toDate(), updatedAt: client.updatedAt.toDate() }) as unknown as Client

/**
 * Ann opens Edit; Ben saves `ben` on another device and the listener updates Ann's screen; Ann then saves her boxes:
 * the client as it was opened, plus what she typed (`ann`). Not in the 1.150.0 record: see the test.
 */
export const EDITED_ELSEWHERE: Record<string, { opened: Partial<typeof STORED>; ben: Partial<typeof STORED> | 'deleted'; ann: Record<string, string> }> = {
  'a phone added, the name changed here': { opened: { phone: '' }, ben: { phone: '0770' }, ann: { name: 'Acme Group' } },
  'an email added, the name changed here': { opened: { email: '' }, ben: { email: 'ben@acme.test' }, ann: { name: 'Acme Group' } },
  'an address added, the name changed here': { opened: { address: '' }, ben: { address: '2 Low Rd' }, ann: { name: 'Acme Group' } },
  'the name changed, the phone changed here': { opened: {}, ben: { name: 'Acme Holdings' }, ann: { phone: '021' } },
  'the phone changed, nothing changed here': { opened: {}, ben: { phone: '0770' }, ann: {} },
  'the phone changed, the phone emptied here': { opened: {}, ben: { phone: '0770' }, ann: { phone: '' } },
  'the client deleted': { opened: {}, ben: 'deleted', ann: { name: 'Acme Group' } },
}

export async function editedElsewhereRecord() {
  mock.timers.enable({ apis: ['Date'], now: NOW })
  try {
    const { useProjectStore } = loadWithFakeFirestore<StoreModule>(new URL('../stores/projectStore.ts', import.meta.url).pathname)
    signInAs('u-actor')
    const out: Record<string, { writes: unknown; listed: Record<string, unknown> | null; error: string | null }> = {}
    for (const [name, { opened, ben, ann }] of Object.entries(EDITED_ELSEWHERE)) {
      const before = { ...STORED, ...opened }
      const now = ben === 'deleted' ? null : { ...before, ...ben }
      resetFirestore(now ? { [`organizations/${ORG}/clients/C1`]: now } : {})
      useProjectStore.setState({ clients: now ? [onScreen(now)] : [] })
      const boxes = { name: before.name, email: before.email, phone: before.phone, address: before.address, ...ann }
      const error = await useProjectStore.getState().updateClient(ORG, onScreen(before), boxes).then(() => null, (failed: Error) => failed.message)
      out[name] = plain({ writes, listed: useProjectStore.getState().clients[0] ?? null, error }) as unknown as (typeof out)[string]
    }
    return out
  } finally {
    mock.timers.reset()
  }
}

export const users = [
  { id: 'u-admin', email: 'admin@x.test', firstName: 'Ada', surname: 'North', role: 'admin', adminAccess: true, isActive: true, passwordSet: true },
  { id: 'u-super', email: 'super@x.test', firstName: 'Sue', surname: 'Peak', role: 'admin', isSuperAdmin: true, adminAccess: true, isActive: true, passwordSet: true },
  { id: 'u-actor', email: 'pat@x.test', firstName: 'Pat', surname: 'Lee', role: 'manager', manager: true, isActive: true, passwordSet: true },
  { id: 'u-op', email: 'op@x.test', firstName: 'Ola', surname: 'Reed', role: 'operative', operativeMode: true, isActive: true, passwordSet: true },
] as unknown as User[]

export const JOB_DOCUMENTS: Array<{ id: string; data: Record<string, unknown> }> = [
  { id: 'P1', data: { jobType: 'catA', customJobType: 'Fit-out' } },
  { id: 'P2', data: { jobType: { rawValue: 'CAT B' }, customJobType: { name: 'Heritage' } } },
  { id: 'P3', data: { type: 'maintenance' } },
  { id: 'P4', data: { worksType: 'Snagging' } },
  { id: 'P5', data: { projectWorksType: 'Decarbonization' } },
  { id: 'P6', data: { siteName: 'No type stored' } },
  { id: 'S1', data: { jobType: 'Small Works', customJobType: ' ' } },
]

type StoreModule = typeof import('../stores/projectStore')
type NoticesModule = typeof import('../notifications/companyActivity')

export async function clientsRecord() {
  mock.timers.enable({ apis: ['Date'], now: NOW })
  try {
    const { useProjectStore } = loadWithFakeFirestore<StoreModule>(new URL('../stores/projectStore.ts', import.meta.url).pathname)
    const { notifyClientCreated } = loadWithFakeFirestore<NoticesModule>(new URL('../notifications/companyActivity.ts', import.meta.url).pathname)
    signInAs('u-actor')

    const creates: Record<string, unknown> = {}
    for (const [name, form] of Object.entries(CREATES)) {
      resetFirestore()
      useProjectStore.setState({ clients: [] })
      const made = await useProjectStore.getState().createClient({ ...form, organizationId: ORG } as never)
      creates[name] = plain({ writes, returned: made, listed: useProjectStore.getState().clients })
    }

    const edits: Record<string, unknown> = {}
    for (const [name, updates] of Object.entries(EDITS)) {
      resetFirestore({ [`organizations/${ORG}/clients/C1`]: { ...STORED } })
      const opened = onScreen(STORED)
      useProjectStore.setState({ clients: [opened] })
      const saved = await useProjectStore.getState().updateClient(ORG, opened, updates as never)
      edits[name] = plain({ writes, returned: saved })
    }

    resetFirestore()
    const notice = { organizationId: ORG, client: { id: 'C1', name: 'Acme Ltd' }, actor: users[2], users }
    await notifyClientCreated(notice)
    const notices = plain(writes)
    await notifyClientCreated(notice)
    const writesAfterRetry = writes.length

    return { creates, edits, notices, writesAfterRetry }
  } finally {
    mock.timers.reset()
  }
}

const PARENTS: Array<[string, string]> = [
  ['J-1', 'Station Road'], [' J-1 ', ' Station Road '], ['', 'Station Road'], ['J-1', ''], ['', ''], [' ', '  '],
]

export function namesRecord() {
  return {
    recovered: jobTypesRecoveredFromJobs(JOB_DOCUMENTS),
    parents: PARENTS.map(([jobNumber, siteName]) => variationParentName({ jobNumber, siteName })),
  }
}
