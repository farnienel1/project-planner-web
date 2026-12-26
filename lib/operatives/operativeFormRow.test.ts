/**
 * The website's "Edit catalogue row" form (web's own store on the in-memory Firestore): what the person did not change is
 * not written, so certificate dates, certificate files, notes and a colleague's change made meanwhile stay.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { Operative } from '../../types/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'

const { useOperativeStore } = loadWithFakeFirestore<typeof import('../stores/operativeStore.ts')>('../stores/operativeStore.ts')
const { operativeFromForm } = loadWithFakeFirestore<typeof import('./operativeFormRow.ts')>('../operatives/operativeFormRow.ts')
const { setSecuritySwitchConfigForTests } = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

const ORG = 'org-1'
const PATH = `organizations/${ORG}/operatives/A1`
const at = (day: string) => new FakeTimestamp(Date.parse(`${day}T09:30:00Z`))
const row = () => ({
  id: 'A1', firstName: 'Sam', lastName: 'Lee', name: 'Sam Lee', email: '', phone: '0700', startDate: at('2025-01-06'), skills: ['s1'], isActive: true,
  notes: 'Keys to unit 4', currencySymbol: '£', payBasis: 'day', dayRate: 200, hourlyRate: 0,
  qualifications: [{ id: 'q1', name: 'CSCS', hasEndDate: true, endDate: at('2027-05-01'), createdAt: at('2025-01-06'), updatedAt: at('2025-01-06') }],
  qualificationExpiryDates: { q1: at('2027-05-01') }, qualificationCertificateURLs: { q1: 'https://files.test/q1.pdf' },
  tradeTypePreset: 'Electrician', tradeTypeCustom: '', organizationId: ORG, createdAt: at('2025-01-06'), updatedAt: at('2025-01-06'),
})

const open = async () => (await useOperativeStore.getState().getOperative(ORG, 'A1')) as Operative
const boxes = (opened: Operative) => ({
  firstName: opened.firstName, lastName: opened.lastName, email: opened.email, phone: opened.phone || '', startDate: '2025-01-06',
  tradeTypePreset: opened.tradeTypePreset || '', tradeTypeCustom: opened.tradeTypeCustom || '', isActive: opened.isActive,
})
const save = (opened: Operative, form: Partial<ReturnType<typeof boxes>>, rates = { payBasis: 'day' as const, dayRate: 200 }) =>
  useOperativeStore.getState().saveOperative(
    ORG,
    operativeFromForm({
      opened, form: { ...boxes(opened), ...form }, rates, organizationId: ORG, createdAt: opened.createdAt, openedStartDay: '2025-01-06', timeZone: 'Europe/London',
    }),
    opened
  )
const written = () => writes.filter((write) => write.path === PATH).map((write) => Object.keys(write.data as object).filter((key) => !/^updated/.test(key)))

beforeEach(() => {
  signInAs('ann')
  setSecuritySwitchConfigForTests({ privatePay: false })
  resetFirestore({ [PATH]: row() })
  useOperativeStore.setState({ operatives: [] })
})

for (const privatePay of [false, true])
  test(`only the phone number changed: only the phone number is written (private pay ${privatePay ? 'on' : 'off'})`, async () => {
    setSecuritySwitchConfigForTests({ privatePay })
    await save(await open(), { phone: '0799' })
    assert.deepEqual(written(), [['phone']])
    const { updatedAt: _a, updatedBy: _b, updatedFrom: _c, ...after } = store.get(PATH)!
    const { updatedAt: _d, ...before } = row()
    assert.deepEqual(after, { ...before, phone: '0799' })
  })

test("a colleague's change made while the form was open stays, on the server and on screen", async () => {
  const opened = await open()
  const meanwhile = { phone: '0711', dayRate: 220, isActive: false, qualificationExpiryDates: { q1: at('2030-05-01') } }
  store.set(PATH, { ...row(), ...meanwhile })
  useOperativeStore.setState({ operatives: [await open()] })
  await save(opened, { tradeTypePreset: 'Plumber' })
  assert.deepEqual(written(), [['tradeTypePreset']])
  assert.deepEqual({ ...store.get(PATH)!, updatedAt: null, updatedBy: null, updatedFrom: null }, { ...row(), ...meanwhile, tradeTypePreset: 'Plumber', updatedAt: null, updatedBy: null, updatedFrom: null })
  const [shown] = useOperativeStore.getState().operatives
  assert.deepEqual([shown.phone, shown.dayRate, shown.isActive, shown.tradeTypePreset], ['0711', 220, false, 'Plumber'])
  assert.equal(shown.qualificationExpiryDates?.q1.toISOString(), '2030-05-01T09:30:00.000Z')
})

test('what is changed is written: an emptied phone, a new start date and a new rate', async () => {
  await save(await open(), { phone: ' ', startDate: '2025-02-03' }, { payBasis: 'day', dayRate: 230 })
  assert.deepEqual(written(), [['phone', 'startDate', 'payBasis', 'dayRate', 'hourlyRate']])
  const after = store.get(PATH)!
  assert.deepEqual([after.phone, after.dayRate, (after.startDate as FakeTimestamp).toDate().toISOString()], ['', 230, '2025-02-03T12:00:00.000Z'])
})

test('nothing changed: nothing is written', async () => {
  await save(await open(), {})
  assert.deepEqual(written(), [])
})

test('an entry deleted elsewhere while it was open is not made again', async () => {
  const opened = await open()
  store.delete(PATH)
  await assert.rejects(save(opened, { phone: '0799' }))
  assert.equal(store.has(PATH), false)
})

test('the form saves against the entry as it was opened', () => {
  const form = readFileSync(new URL('../../components/operatives/OperativeForm.tsx', import.meta.url), 'utf8')
  assert.match(form, /const operative = operativeFromForm\(\{ opened, form,/)
  assert.match(form, /await saveOperative\(organization\.id, operative, opened\)/)
})
