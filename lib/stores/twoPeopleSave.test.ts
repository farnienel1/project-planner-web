/**
 * Two people save one record, through web's own stores on the in-memory Firestore (questions 33, 85, 128): the second
 * save, from a screen opened before the first, keeps the first person's change. And question 109: an admin's change made
 * in company B never reaches a person whose own company is A.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { ProjectTask, Subcontractor, User, Wholesaler } from '../../types/index.ts'
import { FakeTimestamp, hidden, loadWithFakeFirestore, resetFirestore, signInAs, store, trouble, unreadable, writes } from '../testing/firestoreFake.ts'
import { PAY_NOT_READ_MESSAGE, TASK_COPY } from '../canonical/index.ts'
import { editUserEmploymentTypeSection } from '../staff/editUserSections.ts'

type Data = Record<string, unknown>
const { useTaskStore } = loadWithFakeFirestore<typeof import('./taskStore.ts')>('../stores/taskStore.ts')
const { useWholesalerStore } = loadWithFakeFirestore<typeof import('./wholesalerStore.ts')>('../stores/wholesalerStore.ts')
const { useSubcontractorStore } = loadWithFakeFirestore<typeof import('./subcontractorStore.ts')>('../stores/subcontractorStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')

const ORG = 'ORG-1'
const day = (key: string) => new Date(`${key}T00:00:00.000Z`)

beforeEach(() => {
  resetFirestore()
  signInAs('u-actor')
  useTaskStore.setState({ tasks: [] })
  useWholesalerStore.setState({ wholesalers: [] })
  useSubcontractorStore.setState({ subcontractors: [] })
})

// MARK: - Tasks (85, 128)

const TASK = `organizations/${ORG}/tasks/T1`
/** The task as both people's screens hold it, stored by the website itself. */
async function openTask(over: Partial<ProjectTask> = {}): Promise<ProjectTask> {
  await useTaskStore.getState().saveTask(
    {
      id: 'T1', organizationId: ORG, projectId: 'P1', title: 'Fit lights', createdBy: 'Ann', status: 'To Do', priority: 'Normal',
      assignedOperativeId: 'OP1', assignedOperativeIds: ['OP1'], assignedManagerIds: [], dueDate: day('2026-12-21'),
      items: [{ id: 'I1', title: 'First fix' }, { id: 'I2', title: 'Second fix' }], completedItemIds: [], attachedImageURLs: ['https://f/one.jpg'],
      attachedFileURL: 'https://f/old.pdf', attachedFileName: 'old.pdf', createdAt: day('2026-12-01'), updatedAt: day('2026-12-01'), ...over,
    } as ProjectTask,
    null
  )
  return useTaskStore.getState().tasks[0]
}
const save = (task: ProjectTask, change: Partial<ProjectTask>) => useTaskStore.getState().saveTask({ ...task, ...change }, task)
const task = () => store.get(TASK) as Data
const dueDay = () => (task().dueDate as FakeTimestamp).toDate().toISOString().slice(0, 10)

test('85: Ben completes the task while Ann moves the due date: both stay', async () => {
  const opened = await openTask()
  await save(opened, { dueDate: day('2026-12-25'), priority: 'High' })
  await save(opened, { status: 'Completed', completedAt: day('2026-12-24'), completedBy: 'Ben', completionImages: ['https://f/done.jpg'], completedItemIds: ['I1', 'I2'] })
  assert.equal(dueDay(), '2026-12-25')
  assert.equal(task().priority, 'High')
  assert.deepEqual([task().status, task().completedBy, task().completionImages, task().completedItemIds], ['Completed', 'Ben', ['https://f/done.jpg'], ['I1', 'I2']])
  const shown = useTaskStore.getState().tasks[0]
  assert.deepEqual([shown.dueDate?.toISOString().slice(0, 10), shown.status, shown.completionImages], ['2026-12-25', 'Completed', ['https://f/done.jpg']], 'the screen shows both too')
})

test('85: only what this person changed is sent, and a save landing at the same moment is read again', async () => {
  const opened = await openTask()
  writes.length = 0
  // Ann's new date lands between Ben's read and his write.
  trouble.meanwhile.push(() => store.set(TASK, { ...task(), dueDate: new FakeTimestamp(day('2026-12-25').getTime()), completedItemIds: ['I1'] }))
  await save(opened, { completedItemIds: ['I2'] })
  assert.equal(dueDay(), '2026-12-25')
  assert.deepEqual(task().completedItemIds, ['I1', 'I2'], 'both ticks')
  assert.equal(writes.length, 1)
  assert.deepEqual(Object.keys(writes[0].data as Data).sort(), ['completedItemIds', 'items', 'updatedAt', 'updatedBy', 'updatedFrom'].filter((key) => key in (writes[0].data as Data)))
})

test('85: a task somebody completed meanwhile stays completed, by them; Reopen still reopens', async () => {
  const opened = await openTask()
  await save(opened, { status: 'Completed', completedAt: day('2026-12-23'), completedBy: 'Ann', completedItemIds: ['I1', 'I2'] })
  const completed = useTaskStore.getState().tasks[0]
  await save(opened, { status: 'In Progress' })
  assert.deepEqual([task().status, task().completedBy], ['Completed', 'Ann'], 'an old Start')
  await save(opened, { status: 'Completed', completedAt: day('2026-12-24'), completedBy: 'Ben' })
  assert.deepEqual([task().completedBy, (task().completedAt as FakeTimestamp).toDate()], ['Ann', day('2026-12-23')], 'completed twice')
  await save(completed, { status: 'In Progress', completedAt: undefined, completedBy: undefined })
  assert.equal(task().status, 'In Progress')
  assert.equal('completedBy' in task(), false)
})

test('38: Ben completes the task while Ann adds a checklist line: refused until it is ticked', async () => {
  const opened = await openTask({ completedItemIds: ['I1'] })
  const items = [...(opened.items ?? []), { id: 'I3', title: 'Test' }]
  // It lands between Ben's read and his write; the transaction reads it again.
  trouble.meanwhile.push(() => store.set(TASK, { ...task(), items }))
  const completed = { status: 'Completed' as const, completedAt: day('2026-12-24'), completedBy: 'Ben' }
  await assert.rejects(save(opened, { ...completed, completedItemIds: ['I1', 'I2'] }), { message: TASK_COPY.errors.checklistChanged })
  assert.deepEqual([task().status, task().completedItemIds], ['To Do', ['I1']], 'nothing was written')
  await save(opened, { ...completed, completedItemIds: ['I1', 'I2', 'I3'] })
  assert.equal(task().status, 'Completed')
})

test('128: Mia and Max each add a photo: both stay', async () => {
  const opened = await openTask()
  await save(opened, { attachedImageURLs: ['https://f/one.jpg', 'https://f/mia.jpg'] })
  const message = await save(opened, { attachedImageURLs: ['https://f/one.jpg', 'https://f/max.jpg'] })
  assert.deepEqual(task().attachedImageURLs, ['https://f/one.jpg', 'https://f/mia.jpg', 'https://f/max.jpg'])
  assert.equal(message, null)
})

test('128: both changed the PDF: the last one stays, and Max is told', async () => {
  const opened = await openTask()
  assert.equal(await save(opened, { attachedFileURL: 'https://f/mia.pdf', attachedFileName: 'mia.pdf' }), null, 'only Mia so far')
  const message = await save(opened, { attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' })
  assert.deepEqual([task().attachedFileURL, task().attachedFileName], ['https://f/max.pdf', 'max.pdf'])
  assert.equal(message, TASK_COPY.toasts.pdfReplaced)
})

test('128: the save landed and only its answer was lost: Max is still told, and the task is right', async () => {
  const opened = await openTask()
  await save(opened, { attachedFileURL: 'https://f/mia.pdf', attachedFileName: 'mia.pdf' })
  trouble.lostAnswers = 1
  assert.equal(await save(opened, { attachedFileURL: 'https://f/max.pdf', attachedFileName: 'max.pdf' }), TASK_COPY.toasts.pdfReplaced)
  assert.equal(task().attachedFileURL, 'https://f/max.pdf')
})

test('an edit of a record deleted meanwhile is refused, also when the live list has dropped it', async () => {
  const [opened, wholesaler] = [await openTask(), await openWholesaler()]
  store.clear()
  useTaskStore.setState({ tasks: [] })
  useWholesalerStore.setState({ wholesalers: [] })
  await assert.rejects(save(opened, { title: 'Late' }))
  await assert.rejects(useWholesalerStore.getState().saveWholesaler(ORG, { ...wholesaler, trade: 'Plumbing' }, wholesaler))
  assert.equal(store.size, 0, 'nothing is made again')
  // The blank form of a new wholesaler is not an edit.
  await useWholesalerStore.getState().saveWholesaler(ORG, wholesaler, { ...wholesaler, name: '', contacts: [] })
  assert.equal(store.size, 1)
})

// MARK: - Wholesalers and sub contractors (33)

const WHOLESALER = `organizations/${ORG}/wholesalers/W1`
async function openWholesaler(): Promise<Wholesaler> {
  const sam = { id: 'K1', name: 'Sam', email: 'sam@x.test', isPrimary: true, createdAt: day('2026-12-01') }
  await useWholesalerStore.getState().saveWholesaler(
    ORG, { id: 'W1', name: 'City', trade: 'Electrical', contacts: [sam], createdAt: day('2026-12-01'), updatedAt: day('2026-12-01') }, null
  )
  return useWholesalerStore.getState().wholesalers[0]
}

test('33: a wholesaler: the address and the new contact Ann added stay when Ben saves the older copy', async () => {
  const opened = await openWholesaler()
  const saveWholesaler = (next: Wholesaler) => useWholesalerStore.getState().saveWholesaler(ORG, next, opened)
  const bo = { id: 'K2', name: 'Bo', email: 'bo@x.test', isPrimary: false, createdAt: day('2026-12-20') }
  await saveWholesaler({ ...opened, address: '1 High St', contacts: [{ ...opened.contacts[0], email: 'new@x.test' }, bo] })
  await saveWholesaler({ ...opened, trade: 'Plumbing', contacts: [{ ...opened.contacts[0], phone: '07' }] })
  const now = store.get(WHOLESALER) as Data
  assert.deepEqual([now.address, now.trade], ['1 High St', 'Plumbing'])
  assert.deepEqual((now.contacts as Data[]).map((row) => [row.id, row.email, row.phone, row.isPrimary]), [['K1', 'new@x.test', '07', true], ['K2', 'bo@x.test', undefined, false]])
  assert.deepEqual(useWholesalerStore.getState().wholesalers[0].contacts.map((row) => row.id), ['K1', 'K2'], 'the screen shows both too')
})

const FIRM = `organizations/${ORG}/subcontractors/F1`
test('33: a sub contractor: the website address and the phone number Ann saved stay when Ben saves the older copy', async () => {
  const lee = { id: 'C1', name: 'Sam Lee', email: '', contactNumber: '1', position: 'Finance', createdAt: day('2026-12-01') }
  const firm = { id: 'F1', name: 'Steele', subcontractorType: 'Roofing', contacts: [lee], createdAt: day('2026-12-01'), updatedAt: day('2026-12-01') } as Subcontractor
  await useSubcontractorStore.getState().saveSubcontractor(ORG, firm, null)
  const opened = useSubcontractorStore.getState().subcontractors[0]
  const saveFirm = (next: Subcontractor) => useSubcontractorStore.getState().saveSubcontractor(ORG, next, opened)
  await saveFirm({ ...opened, website: 'steele.test', contacts: [{ ...opened.contacts[0], contactNumber: '22' }] })
  await saveFirm({ ...opened, address: '1 High St', contacts: [{ ...opened.contacts[0], email: 'sam@x.test' }] })
  const now = store.get(FIRM) as Data
  assert.deepEqual([now.website, now.address], ['steele.test', '1 High St'])
  assert.deepEqual((now.contacts as Data[]).map((row) => [row.id, row.email, row.contactNumber]), [['C1', 'sam@x.test', '22']])
  assert.equal(useSubcontractorStore.getState().subcontractors[0].website, 'steele.test', 'the screen shows it too')
})

test('33: a contact added in the same moment as this save is read again, never written over', async () => {
  const opened = await openWholesaler()
  trouble.meanwhile.push(() => {
    const now = store.get(WHOLESALER) as Data
    store.set(WHOLESALER, { ...now, contacts: [...(now.contacts as Data[]), { id: 'K9', name: 'Cy', email: 'cy@x.test', isPrimary: false }] })
  })
  await useWholesalerStore.getState().saveWholesaler(ORG, { ...opened, contacts: [{ ...opened.contacts[0], phone: '07' }] }, opened)
  assert.deepEqual(((store.get(WHOLESALER) as Data).contacts as Data[]).map((row) => row.id), ['K1', 'K9'])
})

// MARK: - A person of another company (109)

const sam = (): Data => ({
  email: 'sam@x.test', firstName: 'Sam', surname: 'Lee', organizationId: 'COMPANY-A', role: 'operative', isActive: true, passwordSet: true, policyAccepted: true,
  operativeMode: true, materials: true, siteAudit: true, projects: true, smallWorks: true, dailyOverview: true, wholesalersOrderHistory: true,
  permissions: { operativeMode: true, materials: true, siteAudit: true, projects: true, smallWorks: true, dailyOverview: true, wholesalersOrderHistory: true },
  tradeTypePreset: 'Electrician', annualLeaveEnabled: true, annualLeaveDaysPerYear: 28, employmentType: 'self_employed', timesheetsEnabled: true,
})
async function editSam(openCompany: string, change: (user: User) => User): Promise<string> {
  resetFirestore({ 'users/SAM': sam() })
  const opened = (await useUserStore.getState().getUser('SAM')) as User
  try {
    await useUserStore.getState().saveUser(change(opened), openCompany, opened.email, { baseline: opened })
    return 'saved'
  } catch (error) {
    return (error as Error).message
  }
}
const REFUSED = "Change this in Sam's own company."

test('109: in another company a toggle, the trade or an annual leave setting is refused for a saver who is no admin there, and nothing is written', async () => {
  const edits: Record<string, (user: User) => User> = {
    Materials: (user) => ({ ...user, permissions: { ...user.permissions, materials: false } }),
    trade: (user) => ({ ...user, tradeTypePreset: 'Plumber' }),
    'annual leave off': (user) => ({ ...user, annualLeaveEnabled: false }),
    'days per year': (user) => ({ ...user, annualLeaveDaysPerYear: 20 }),
  }
  for (const [name, edit] of Object.entries(edits)) {
    assert.equal(await editSam('COMPANY-B', edit), REFUSED, name)
    assert.deepEqual([writes.length, store.get('users/SAM')], [0, sam()], `${name}: nothing written`)
    assert.equal(await editSam('COMPANY-A', edit), 'saved', `${name} in his own company`)
    assert.notDeepEqual(store.get('users/SAM'), sam(), `${name} in his own company`)
  }
  // The stored company can be a path or in another letter case: still his own.
  resetFirestore()
  assert.equal(await editSam('company-a', edits.trade), 'saved')
})

// MARK: - The rest of a person of another company (1.179.0, P796)

const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const admin = { id: 'u-actor', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User

test('26 Dec: the rate and type company B gives him go on its own pay profile, with private pay on or off, and never onto his account', async () => {
  useAuthStore.setState({ user: admin })
  const rate = (user: User): User => ({ ...user, payBasis: 'day', dayRate: 200, employmentType: 'paye' })
  for (const privatePay of [false, true]) {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    assert.equal(await editSam('COMPANY-B', rate), 'saved', String(privatePay))
    assert.deepEqual(store.get('users/SAM'), sam())
    const { payBasis, dayRate, employmentType } = store.get('organizations/COMPANY-B/payProfiles/SAM') as Data
    assert.deepEqual([payBasis, dayRate, employmentType], ['day', 200, 'paye'])
    assert.equal(writes.some((write) => write.path.startsWith('organizations/COMPANY-A')), false)
  }
})

test('26 Dec: his type here is written only when somebody chose it, self-employed too, and never by itself with a rate', async () => {
  useAuthStore.setState({ user: admin })
  useOrganizationDocumentStore.setState({ organizationId: 'COMPANY-B', data: null })
  const hisPayHere = async (change: (user: User) => User, stored?: Data) => {
    resetFirestore({ 'users/SAM': { ...sam(), dayRate: 250 }, ...(stored ? { 'organizations/COMPANY-B/payProfiles/SAM': stored } : {}) })
    const opened = (await useUserStore.getState().getUser('SAM', { payEditor: true })) as User
    await useUserStore.getState().saveUser(change(opened), 'COMPANY-B', opened.email, { baseline: opened })
    assert.deepEqual(store.get('users/SAM'), { ...sam(), dayRate: 250 })
    const { dayRate, employmentType } = (store.get('organizations/COMPANY-B/payProfiles/SAM') ?? {}) as Data
    return [opened.employmentType, dayRate, employmentType]
  }
  const own = useAuthStore.getState().organization
  useAuthStore.setState({ organization: { id: 'COMPANY-B', name: 'B' } as never })
  for (const privatePay of [false, true]) {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    assert.deepEqual(await hisPayHere((user) => ({ ...user, employmentType: 'self_employed' })), [undefined, undefined, 'self_employed'])
    assert.deepEqual(await hisPayHere((user) => ({ ...user, employmentType: 'paye' })), [undefined, undefined, 'paye'])
    // The Operatives page saves a rate only: no type is made up.
    assert.deepEqual(await hisPayHere((user) => ({ ...user, payBasis: 'day', dayRate: 200 })), [undefined, 200, undefined])
    assert.deepEqual(await hisPayHere((user) => ({ ...user, dayRate: 220 }), { userId: 'SAM', payBasis: 'day', dayRate: 200, employmentType: 'self_employed' }), ['self_employed', 220, 'self_employed'])
  }
  useAuthStore.setState({ organization: own })
  useOrganizationDocumentStore.setState({ organizationId: '', data: null })
})

test('26 Dec: while his pay here cannot be read Edit user does not open, and nothing is saved over a PAYE stored here', async () => {
  useAuthStore.setState({ user: admin })
  useOrganizationDocumentStore.setState({ organizationId: 'COMPANY-B', data: null })
  const own = useAuthStore.getState().organization
  useAuthStore.setState({ organization: { id: 'COMPANY-B', name: 'B' } as never })
  const path = 'organizations/COMPANY-B/payProfiles/SAM'
  for (const privatePay of [false, true]) {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    resetFirestore({ 'users/SAM': sam(), [path]: { employmentType: 'paye' } })
    const { getUser, saveUser } = useUserStore.getState()
    const opened = (await getUser('SAM', { payEditor: true })) as User
    assert.equal(opened.employmentType, 'paye')
    unreadable.add(path)
    await assert.rejects(getUser('SAM', { payEditor: true }), { message: PAY_NOT_READ_MESSAGE })
    // A save that has to read his pay here itself (no copy an editor opened).
    await assert.rejects(saveUser({ ...opened, payBasis: 'day', dayRate: 200, employmentType: 'self_employed' }, 'COMPANY-B', opened.email), { message: PAY_NOT_READ_MESSAGE })
    assert.deepEqual([writes.length, store.get(path)], [0, { employmentType: 'paye' }])
    unreadable.delete(path)
    assert.equal(((await getUser('SAM', { payEditor: true })) as User).employmentType, 'paye')
  }
  useAuthStore.setState({ organization: own })
})

test('26 Dec: an Operatives manager who may not read his pay here is not told "Not set", and saves no pay of his', async () => {
  const lee = { ...admin, id: 'lee', role: 'manager', isSuperAdmin: false, organizationId: 'COMPANY-B', permissions: { manager: true, operatives: true } } as unknown as User
  const own = useAuthStore.getState()
  useOrganizationDocumentStore.setState({ organizationId: 'COMPANY-B', data: null })
  useAuthStore.setState({ user: lee, organization: { id: 'COMPANY-B', name: 'B' } as never })
  signInAs('lee')
  const path = 'organizations/COMPANY-B/payProfiles/SAM'
  const mirror = 'organizations/COMPANY-B/operativeProfiles/SAM'
  const stored = { payBasis: 'day', dayRate: 200, employmentType: 'paye' }
  for (const privatePay of [false, true]) {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    resetFirestore({ 'users/SAM': { ...sam(), dayRate: 250, payBasis: 'day' }, [path]: stored, [mirror]: { userId: 'SAM', dayRate: 200 } })
    const { getUser, saveUser } = useUserStore.getState()
    hidden.add(path).add(mirror)
    const opened = (await getUser('SAM', { payEditor: true })) as User
    assert.deepEqual([opened.payRefused, opened.dayRate, opened.employmentType], [true, undefined, undefined])
    assert.equal(editUserEmploymentTypeSection({ ...lee, role: 'admin', permissions: { adminAccess: true } } as unknown as User, opened, []).shown, false)
    // The rest of the form is saved, a rate that came with it is not: neither with the opened copy nor without one.
    const typed = { ...opened, firstName: 'Samuel', payBasis: 'day', dayRate: 210, employmentType: 'self_employed' } as User
    const payHistoryRows = [{ id: 'H-1', fields: { userId: 'SAM', dayRate: 210 } }]
    for (const options of [{ baseline: opened, payHistoryRows }, { payHistoryRows }]) {
      writes.length = 0
      await saveUser(typed, 'COMPANY-B', opened.email, options)
      assert.deepEqual(writes.filter((write) => /payProfiles|RateHistory|operativeProfiles|^users/.test(write.path)), [])
    }
    assert.equal((store.get('organizations/COMPANY-B/memberNames/SAM') as Data).firstName, 'Samuel')
    // Nothing stored here is still "Not set".
    hidden.clear()
    store.delete(path)
    assert.equal(((await getUser('SAM', { payEditor: true })) as User).payRefused, undefined)
  }
  useAuthStore.setState(own)
})

test('P796 1: while pay is not private a day rate in his own company goes on his account, as before', async () => {
  // Nobody signed in to the store: the pay profile is not written, so only the account is looked at.
  useAuthStore.setState({ user: null })
  const rate = (user: User): User => ({ ...user, payBasis: 'day', dayRate: 250 })
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  assert.equal(await editSam('COMPANY-A', rate), 'saved')
  assert.equal((store.get('users/SAM') as Data).dayRate, 250)
  switches.setSecuritySwitchConfigForTests({ privatePay: true })
  assert.equal(await editSam('COMPANY-B', rate), 'saved', 'private pay: this company keeps its own')
  assert.equal(writes.some((write) => write.path === 'users/SAM'), false, 'his account is not touched, not even its save stamps')
  assert.equal(await editSam('COMPANY-B', (user) => ({ ...rate(user), mobileNumber: '07700 900123' })), REFUSED)
  assert.equal(await editSam('COMPANY-A', rate), 'saved')
  assert.deepEqual(writes.filter((write) => write.path === 'users/SAM').map((write) => Object.keys(write.data as Data)), [['updatedAt']], 'his own company: as before')
  switches.setSecuritySwitchConfigForTests(null)
})

test('P796 4, 26 Dec: the mobile number given in another company goes on its own record of him, by an admin there or by himself', async () => {
  useAuthStore.setState({ user: admin })
  const mobile = (user: User): User => ({ ...user, mobileNumber: '07700 900123' })
  const here = 'organizations/COMPANY-B/memberDetails/SAM'
  assert.equal(await editSam('COMPANY-B', mobile), 'saved')
  assert.equal((store.get(here) as Data).mobileNumber, '07700 900123')
  assert.deepEqual(store.get('users/SAM'), sam(), 'his account is as it was')
  assert.equal(await editSam('COMPANY-A', mobile), 'saved')
  assert.equal((store.get('users/SAM') as Data).mobileNumber, '07700 900123')
  assert.equal([...store.keys()].some((path) => path.includes('memberDetails')), false, 'his own company keeps no record')
  assert.equal(await editSam('COMPANY-B', (user) => ({ ...user, firstName: 'Samuel' })), 'saved')
  assert.equal((store.get('users/SAM') as Data).firstName, 'Sam', 'his account keeps its name')
  signInAs('SAM')
  assert.equal(await editSam('COMPANY-B', mobile), 'saved')
  assert.equal((store.get(here) as Data).mobileNumber, '07700 900123')
  assert.equal((store.get('users/SAM') as Data).mobileNumber, undefined)
})

test('P796 2: Delete user in another company is refused with his name, and nothing goes; in his own he goes', async () => {
  useAuthStore.setState({ user: admin })
  const people = [{ ...admin, id: 'SAM', email: 'sam@x.test', firstName: 'Sammy' }]
  for (const [organizationId, roster, message] of [
    ['COMPANY-B', people, "Sammy's account belongs to another company, so it can only be deleted there."],
    ['COMPANY-B', undefined, "Sam's account belongs to another company, so it can only be deleted there."],
  ] as const) {
    resetFirestore({ 'users/SAM': sam(), 'organizations/COMPANY-B': { creatorUserId: 'u-actor' } })
    const before = JSON.stringify([...store])
    await assert.rejects(useUserStore.getState().deleteUser('SAM', { organizationId, email: 'sam@x.test', roster }), { message })
    assert.equal(JSON.stringify([...store]), before)
  }
  resetFirestore({ 'users/SAM': sam(), 'organizations/COMPANY-A': { creatorUserId: 'u-actor', members: { SAM: 'operative' } } })
  await useUserStore.getState().deleteUser('SAM', { organizationId: 'COMPANY-A', email: 'sam@x.test' })
  assert.equal(store.has('users/SAM'), false)
})

test('P796 5: his entry here keeps its own status and pay; Deactivate and Reactivate here still reach it', async () => {
  useAuthStore.setState({ user: admin })
  const row = { firstName: 'S', lastName: 'Lee', name: 'S Lee', email: 'sam@x.test', isActive: false, payBasis: 'day', dayRate: 150 }
  const copyOnto = async (company: string, activeHere?: boolean) => {
    const path = `organizations/${company}/operatives/OP1`
    resetFirestore({ 'users/SAM': { ...sam(), payBasis: 'day', dayRate: 200 }, [path]: row })
    const user = (await useUserStore.getState().getUser('SAM')) as User
    await useUserStore.getState().syncLinkedOperative(company, user, [{ id: 'OP1', ...row }] as never, { actor: 'staff', roster: [user], activeHere })
    const { firstName, isActive, dayRate } = store.get(path) as Data
    return [firstName, isActive, dayRate]
  }
  assert.deepEqual(await copyOnto('COMPANY-B'), ['Sam', false, 150])
  assert.deepEqual(await copyOnto('COMPANY-B', true), ['Sam', true, 150])
  assert.deepEqual(await copyOnto('COMPANY-A'), ['Sam', true, 200], 'his own company: as before')
})

test('P796 5: a manager in his own company and an operative here: Deactivate here reaches his entry', async () => {
  useAuthStore.setState({ user: admin })
  const row = { firstName: 'S', lastName: 'Lee', name: 'S Lee', email: 'sam@x.test', isActive: true, payBasis: 'day', dayRate: 150 }
  const manager = { ...sam(), role: 'manager', operativeMode: false, manager: true, permissions: { manager: true }, payBasis: 'day', dayRate: 200 }
  const turnOff = async (company: string, role?: string) => {
    const path = `organizations/${company}/operatives/OP1`
    resetFirestore({ 'users/SAM': manager, [path]: row })
    useOrganizationDocumentStore.setState({ organizationId: company, data: role ? { members: { SAM: role } } : null })
    const user = (await useUserStore.getState().getUser('SAM')) as User
    assert.equal(user.permissions.operativeMode, false)
    await useUserStore.getState().syncLinkedOperative(company, { ...user, isActive: false }, [{ id: 'OP1', ...row }] as never, { actor: 'staff', roster: [user], activeHere: false })
    const { isActive, dayRate } = store.get(path) as Data
    return [isActive, dayRate]
  }
  assert.deepEqual(await turnOff('COMPANY-B', 'operative'), [false, 150])
  assert.deepEqual(await turnOff('COMPANY-B'), [false, 150], 'the members list not read yet')
  assert.deepEqual(await turnOff('COMPANY-B', 'manager'), [false, 150], '1.191.0: a manager here too, or managers here would still read Active')
  assert.deepEqual(await turnOff('COMPANY-A', 'operative'), [true, 150], 'his own company: as before')
  useOrganizationDocumentStore.setState({ organizationId: '', data: null })
})
