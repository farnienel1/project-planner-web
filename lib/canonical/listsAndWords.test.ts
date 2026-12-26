/** Points 129 to 151 of the owner's list of smaller faults (26 December): lists, search and what screens say. */
import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index'
import { listsAndWordsCases } from './listsAndWords.samples'

test('point 136: a person’s days of leave a year are refused over 365 and below 0, never cut or replaced; 0 is allowed', () => {
  const refused = { days: null, message: R.LEAVE_DAYS_PER_YEAR_MESSAGE }
  for (const typed of ['-1', '365.5', '366', 400]) assert.deepEqual(R.addUserLeaveDaysCheck(typed, { daysPerYear: 28 }), refused, String(typed))
  assert.deepEqual(R.addUserLeaveDaysCheck('27,5', { daysPerYear: 28 }), { days: 27.5, message: null })
  assert.deepEqual(R.addUserLeaveDaysCheck('365', null), { days: 365, message: null })
  // A person may have none, and a company that stored 0 (the form then opens on "0") can still invite.
  for (const typed of ['0', 0, '']) assert.deepEqual(R.addUserLeaveDaysCheck(typed, { daysPerYear: 0 }), { days: 0, message: null })
  assert.deepEqual(R.addUserLeaveDaysCheck('0', { daysPerYear: 28 }), { days: 0, message: null })
  // The company's own setting: never 0.
  assert.equal(R.annualLeaveDaysPerYearCheck('0').message, R.LEAVE_DAYS_PER_YEAR_MESSAGE)
  // Nothing typed, or words: the company's own days, as before.
  assert.deepEqual([' ', 'abc', null].map((typed) => R.addUserLeaveDaysCheck(typed, { daysPerYear: 28 }).days), [28, 28, 28])
})

test('point 139: an operative with no staff entry is told so before they fill anything in', () => {
  const plan = (viewerLevel: 'operative' | 'manager' | 'admin' | null, operatives: object[] = []) =>
    R.qualificationRowPlan({ person: { id: 'u-cal', email: 'cal@x.test' }, viewerLevel, operatives: operatives as never, listLoaded: true })
  assert.deepEqual(plan('operative'), {
    decision: 'create', rowId: 'u-cal', viewerMayCreate: false,
    message: 'Your account is not linked to an operative profile yet. Ask an admin to link it in Manage Users.',
  })
  assert.deepEqual([plan('manager').message, plan('admin').message, plan(null).message], [null, null, null])
  assert.deepEqual(plan('operative', [{ id: 'row', email: 'cal@x.test' }]), { decision: 'existing', rowId: 'row', viewerMayCreate: false, message: null })
})

test('point 138: every id a job’s material lines may be filed under', () => {
  assert.deepEqual(R.jobRecordIds('3f2504e0-4f89-41d3-9a0c-0305e82c3301'), ['3f2504e0-4f89-41d3-9a0c-0305e82c3301', '3F2504E0-4F89-41D3-9A0C-0305E82C3301'])
  const made = R.variationParentIdForms('job_42')[1]
  assert.deepEqual(R.jobRecordIds('job_42'), ['job_42', 'JOB_42', made])
  assert.deepEqual(R.jobRecordIds(' '), [])
  const rows = [{ id: 'a', projectId: 'Job_42' }, { id: 'b', projectId: made.toLowerCase() }, { id: 'c', projectId: 'job_43' }, { id: 'd', projectId: null }]
  assert.deepEqual(R.jobRecordRows(rows, 'job_42').map((row) => row.id), ['a', 'b'])
  assert.deepEqual(R.jobRecordRows(rows, ''), [])
})

test('point 144: a clash card says the real times: a morning is not "AM", a manager’s 08:00–12:00 is not "All day"', () => {
  const people = [{ id: 'U-1', firstName: 'Mo', surname: 'Khan', role: 'manager', isActive: true, permissions: { manager: true } }]
  const place = (id: string, more: object) => ({ id, userId: 'U-1', dayKey: '2026-11-17', locationType: 'office', ...more })
  const day = { ...R.DEFAULT_PAYROLL_POLICY }
  const input = { operatives: [], users: people, jobs: [], day, timeZone: 'Europe/London', bookings: [], managerBookings: [
    place('M1', { timeSlot: 'full_day', workStartTime: '08:00', workEndTime: '12:00' }), place('M2', { timeSlot: 'morning' }), place('M3', { timeSlot: 'full_day' }),
  ] } as never
  const [card] = R.managerClashCards(input)
  const am = R.slotInterval({ timeSlot: 'AM' }, day)!
  const morning = `${R.formatClockMinutes(am.start)}–${R.formatClockMinutes(am.end)}`
  assert.deepEqual(Object.fromEntries(card.entries.map((entry, i) => [entry.bookingId, [entry.timeLabel, card.places[i].time, card.card.entries[i].time]])), {
    M1: ['08:00–12:00', '08:00–12:00', '08:00–12:00'],
    M2: [morning, morning, morning],
    M3: ['full day', 'full day', 'All day'],
  })
})

test('point 145: an Evening whose break alone was changed is still an Evening, with the same pay as before', () => {
  const stored = { collection: 'bookings' as const, timeSlot: 'EVENING', workStartTime: '16:00', workEndTime: '23:00', isBreakRemoved: false }
  const save = (times: object = {}, row: object = {}, collection: 'bookings' | 'managerSiteBookings' = 'bookings') =>
    R.editSlotSave({ chip: 'CUSTOM', collection, times: { workStartTime: '16:00', workEndTime: '23:00', isBreakRemoved: true, ...times }, stored: { ...stored, ...row } })
  const kept = { timeSlot: 'EVENING', workStartTime: '16:00', workEndTime: '23:00', isBreakRemoved: true, hoursChanged: true }
  assert.deepEqual(save(), kept)
  assert.deepEqual(save({ isBreakRemoved: false }, { isBreakRemoved: true, timeSlot: 'Overtime' }), { ...kept, timeSlot: 'Overtime', isBreakRemoved: false })
  // Other times, another list, or a Custom booking: as before.
  assert.equal(save({ workEndTime: '22:00' }).timeSlot, 'CUSTOM_HOURS')
  assert.equal(save({}, {}, 'managerSiteBookings').timeSlot, 'CUSTOM_HOURS')
  assert.equal(save({}, { timeSlot: 'CUSTOM' }).timeSlot, 'CUSTOM_HOURS')
  assert.equal(save({}, { timeSlot: 'NIGHT' }).timeSlot, 'CUSTOM_HOURS')
  // The lunch warning is asked as before: about custom hours once anything was changed, never about an Evening nobody changed.
  const asked = ({ hoursChanged, ...hours }: ReturnType<typeof save>) => R.editSlotBreakWarningHours({ chip: 'CUSTOM', hoursChanged, hours })
  assert.deepEqual(asked(save()), { timeSlot: 'CUSTOM_HOURS', workStartTime: '16:00', workEndTime: '23:00', isBreakRemoved: true })
  assert.equal(asked(save({ isBreakRemoved: false })).timeSlot, 'EVENING')
  const overLunch = { workStartTime: '11:00', workEndTime: '15:00' }
  const warns = (stored: boolean, chosen: boolean) =>
    R.customHoursBreakWarning(R.DEFAULT_PAYROLL_POLICY, '2026-11-17', asked(save({ ...overLunch, isBreakRemoved: chosen }, { ...overLunch, isBreakRemoved: stored })), 'Europe/London') !== null
  assert.deepEqual([warns(true, false), warns(false, true), warns(false, false)], [true, false, false])
  for (const dayKey of ['2026-11-17', '2026-11-21', '2026-11-22'])
    for (const isBreakRemoved of [true, false]) {
      const pay = (timeSlot: string) => R.bookingPayrollHours({ timeSlot, workStartTime: '16:00', workEndTime: '23:00', isBreakRemoved, policy: R.DEFAULT_PAYROLL_POLICY, dayKey, timeZone: 'Europe/London' })
      assert.deepEqual(pay('EVENING'), pay('CUSTOM_HOURS'))
      assert.deepEqual(pay('Overtime'), pay('CUSTOM_HOURS'))
    }
})

test('point 148: the custom range’s button names its own page', () => {
  assert.deepEqual((['overtime', 'priceWork', 'expense'] as const).map(R.payeRangeButtonLabel), ['View Overtime', 'View Price work', 'View Expenses'])
})

test('point 151: one toolbox talk PDF: the same steps for every app, times in the organisation’s zone, nothing over the footer', () => {
  const talk = { id: 'T1', referenceCode: 'TBT-1', title: 'Ladders', isGeneral: true, trades: [], purpose: 'Read this.', keyPoints: ['Check it.', 'Three points of contact.'], status: 'approved', version: 2 }
  const users = [{ id: 'U-1', firstName: 'Pat', surname: 'Lee', tradeTypePreset: 'Scaffolder' }]
  const texts = (layout: R.ToolboxTalkPdfLayout) => layout.pages.map((page) => page.ops.flatMap((op) => (op.kind === 'text' ? [op.text] : [])))
  const signed = { id: 's1', userId: 'u-1', status: 'signed', signedAtMs: Date.parse('2026-07-01T23:30:00Z'), image: { width: 520, height: 130 } }
  const sent = { talk, issue: { weekCommencingMs: Date.parse('2026-06-28T23:00:00Z') }, projectLabel: 'C123', users, timeZone: 'Europe/London' }

  const one = R.toolboxTalkPdfLayout({ ...sent, signatures: [signed, { id: 's2', userId: 'gone', status: 'pending' }] })
  assert.equal(one.pages.length, 1)
  for (const text of ['TBT-1', 'Ladders', 'General H&S', 'v2', 'Approved', 'C123', 'W/C 29 Jun 2026', 'KEY CONTROL POINTS', 'Pat Lee', 'Scaffolder', '2 Jul 2026, 00:30', 'Awaiting', '1 of 2 operatives signed.', 'Generated by Project Planner · TBT-1 · v2'])
    assert.ok(texts(one)[0].includes(text), text)
  const pictures = one.pages[0].ops.filter((op) => op.kind === 'image')
  assert.deepEqual(pictures.map((op) => [op.ref, Math.round((op.w / op.h) * 100) / 100]), [[R.toolboxTalkPdfSignatureRef('s1'), 4]])
  assert.deepEqual(one.info, { title: 'Ladders', author: 'Project Planner', subject: 'Toolbox talk TBT-1' })

  // From the library, nobody sent it yet.
  const library = texts(R.toolboxTalkPdfLayout({ talk }))[0]
  assert.ok(library.includes('Library talk') && library.includes('W/C -') && library.includes('0 of 1 operatives signed.'))

  // Many people and one very long point: more pages, every person and word on them, the table's heading on each.
  const crowd = Array.from({ length: 60 }, (_, index) => ({ ...signed, id: `s${index}`, userId: `person-${index}`, image: null }))
  const long = R.toolboxTalkPdfLayout({ ...sent, talk: { ...talk, keyPoints: ['Mind the edge. '.repeat(900)] }, signatures: crowd })
  const all = texts(long)
  assert.equal(all.flat().join(' ').split('Mind').length - 1, 900)
  for (let index = 0; index < 60; index += 1) assert.ok(all.flat().includes(`person-${index}`))
  for (const page of all) assert.equal(page.some((text) => text.startsWith('person-')), page.includes('SIGNATURE'))
  for (const page of long.pages)
    for (const op of page.ops) if (op.kind === 'text' && !op.text.startsWith('Generated')) assert.ok(op.baseline <= long.page.height - 40, op.text)
  assert.deepEqual(JSON.parse(JSON.stringify(long)), long)
})

test('point 169: "New task" offers every live job, the projects first, as the website did', () => {
  const projects = [{ id: 'P1', jobNumber: 'C123', siteName: 'Station Rd', isLive: true }, { id: 'P2', jobNumber: 'C9', isLive: false }, { id: 'P3', jobNumber: 'C7', siteName: '' }]
  assert.deepEqual(R.newTaskJobs({ projects, smallWorks: [{ id: 'S1', siteName: 'Mill Lane' }, { id: 'S2' }] }), [
    { id: 'P1', kind: 'project', code: 'C123', name: 'Station Rd', label: 'Project · C123 Station Rd' },
    { id: 'P3', kind: 'project', code: 'C7', name: 'C7', label: 'Project · C7 C7' },
    { id: 'S1', kind: 'smallWorks', code: '', name: 'Mill Lane', label: 'Small works · Mill Lane' },
    { id: 'S2', kind: 'smallWorks', code: '', name: 'Untitled', label: 'Small works · Untitled' },
  ])
  assert.deepEqual(R.newTaskJobs({}), [])
})

test('every contract sample is plain JSON, and its answers are not empty', () => {
  const cases = listsAndWordsCases()
  for (const sample of cases) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
  const answer = (fn: string, name: string) => cases.find((sample) => sample.function === fn && sample.name === name)?.expected as never
  assert.deepEqual((answer('superAdminSuccessors', 'by name, one without a name by email') as Array<{ id: string }>).map((row) => row.id), ['u-2', 'u-3', 'u-1'])
  assert.ok(answer('qualificationLibraryDelete', 'a ready-made one leaves a mark'))
  assert.deepEqual(answer('qualificationLibraryDelete', "the company's own is deleted"), { documentId: 'own-1', write: null })
})
