import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DATA_PARITY_SKIP_REASONS,
  LAST_SEEN_TIMINGS,
  MATERIAL_STATUS_LABELS,
  SITE_AUDIT_TYPES,
  VARIATION_WORKBOOK_TEXT,
  dataParityCheck,
  dataParityLogEntry,
  dataParitySummary,
  deadlineReminderNotices,
  jobQueryPlan,
  materialCutOffReminderPlan,
  materialStatusLabel,
  operativeJobIds,
  parseWarningDetection,
  qualificationExpiryReminders,
  resolveWarningDetectionRaw,
  signInEmailMessage,
  signInFormMessages,
  variationParentIdForms,
  variationWorkbookText,
} from '@/lib/canonical'
import { operativeRowsByPerson, operativeRowsForPerson } from './operativeQualifications'

const zone = 'Europe/London'

test('P26: an operative with a task on a job and no booking reads that job', () => {
  const viewer = { ids: ['U1'], email: 'op@x.test', role: { isAdmin: false, isManager: false, isOperativeMode: true } }
  const context = { bookings: [], tasks: [{ projectId: 'JOB-T', assignedOperativeIds: ['u1'] }] }
  const documentIds = operativeJobIds(viewer as never, context as never)
  assert.deepEqual(documentIds, ['JOB-T'])
  const plan = jobQueryPlan(viewer as never, { documentIds })
  assert.deepEqual(plan.seesEvery, { projects: false, smallWorks: false })
  assert.ok(JSON.stringify(plan.queries).includes('JOB-T'))
})

test('P26: warning settings: the top level wins; people excluded in the older place are kept only when it has no list', () => {
  const nested = { excludedUserIdsFromUnbookedWarnings: ['u9'], clashLookaheadDays: 3 }
  const top = { detectClashes: true, clashLookaheadDays: 5 }
  const read = parseWarningDetection(resolveWarningDetectionRaw(top, nested))
  assert.equal(read.clashLookaheadDays, 5)
  assert.deepEqual(read.excludedUserIdsFromUnbookedWarnings, ['u9'])
  assert.deepEqual(resolveWarningDetectionRaw({ excludedUserIdsFromUnbookedWarnings: [] }, nested), { excludedUserIdsFromUnbookedWarnings: [] })
  assert.deepEqual(resolveWarningDetectionRaw(null, nested), nested)
  assert.equal(resolveWarningDetectionRaw(null, null), undefined)
})

test('P28: the ids a job\'s variations may be filed under, the stored one first', () => {
  assert.deepEqual(variationParentIdForms(' 3F2504E0-4F89-41D3-9A0C-0305E82C3301 '), ['3F2504E0-4F89-41D3-9A0C-0305E82C3301'])
  assert.deepEqual(variationParentIdForms('3f2504e0-4f89-41d3-9a0c-0305e82c3301'), ['3f2504e0-4f89-41d3-9a0c-0305e82c3301', '3F2504E0-4F89-41D3-9A0C-0305E82C3301'])
  const derived = variationParentIdForms('job_42')
  assert.equal(derived[0], 'job_42')
  assert.match(derived[1], /^[0-9A-F-]{36}$/)
  assert.deepEqual(variationParentIdForms(null), [])
  assert.deepEqual([...SITE_AUDIT_TYPES].length > 0, true)
})

test('P140: the words around the exported rows, dated on the organisation clock', () => {
  const text = variationWorkbookText({
    companyName: 'Acme', jobNumber: 'C646', jobName: 'Lancelot Place', generatedAtMs: Date.UTC(2026, 6, 1, 23, 30), generatedBy: 'Sam Boss', timeZone: zone, count: 4,
  })
  assert.equal(text.header[1].value, 'C646 · Lancelot Place')
  assert.equal(text.header[2].value, '2 Jul 2026, 00:30 by Sam Boss')
  assert.equal(text.totalsLabel, 'Totals (4)')
  assert.equal(text.summaryTitle, VARIATION_WORKBOOK_TEXT.summarySheet)
})

test('P510: every stored status word has one of the three labels', () => {
  assert.equal(materialStatusLabel('order_placed'), MATERIAL_STATUS_LABELS.ordered)
  assert.equal(materialStatusLabel('quoted'), MATERIAL_STATUS_LABELS.sentForQuote)
  assert.equal(materialStatusLabel(undefined), MATERIAL_STATUS_LABELS.draft)
})

test('P390: last active every 15 minutes, never twice within 2', () => {
  assert.deepEqual(LAST_SEEN_TIMINGS, { intervalSeconds: 900, minGapSeconds: 120 })
})

test('P12: the signed-out email check and the messages both phones show', () => {
  assert.equal(signInEmailMessage(''), 'Please enter your email address.')
  assert.equal(signInEmailMessage('sam@x'), 'Please add a valid email address.')
  assert.equal(signInEmailMessage(`${'a'.repeat(248)}@x.test`), 'Please add a valid email address.')
  assert.equal(signInEmailMessage(' sam@x.test '), null)
  assert.deepEqual(signInFormMessages({ email: 'sam@x', password: ' ' }), ['Please add a valid email address.', 'Please enter your password.'])
  assert.deepEqual(signInFormMessages({ email: 'sam@x.test', password: 'x' }), [])
})

test('P117: a check that compared nothing never says every list matches', () => {
  const first = dataParityCheck({
    lists: [
      { key: 'projects', serverCount: null, localCount: 3 },
      { key: 'clients', serverCount: null, localCount: 3 },
      { key: 'tasks', serverCount: 1, localCount: 1, skipped: 'notListening' },
    ],
  } as never)
  assert.deepEqual(first.checked, [])
  const entry = dataParityLogEntry({ atMs: Date.UTC(2026, 10, 11, 14, 5), trigger: 'open', first })
  assert.deepEqual(dataParitySummary({ entry, timeZone: zone }), {
    tone: 'none',
    title: 'Data check: no lists could be compared this time (checked 14:05)',
    lines: [`Tasks: ${DATA_PARITY_SKIP_REASONS.notListening}`, `Projects, Clients: ${DATA_PARITY_SKIP_REASONS.serverCountUnavailable}`],
  })
})

test('P243: the material cut-off reminder follows the organisation clock and its weekend flags', () => {
  const plan = (user: unknown, materialCutOff: unknown) => materialCutOffReminderPlan({ user, materialCutOff: materialCutOff as never })
  assert.deepEqual(plan({ role: 'manager' }, { materialOrderCutOff: true, materialCutOffHour: 15, materialCutOffMinute: 30, materialCutOffOnSunday: true }), {
    title: 'Material order cut off', body: 'Material order cut off', hour: 15, minute: 30, isoWeekdays: [1, 2, 3, 4, 5, 7],
  })
  assert.equal(plan({ operativeMode: true }, { materialOrderCutOff: true }), null)
  assert.equal(plan({ role: 'admin' }, { materialOrderCutOff: false }), null)
  assert.equal(plan(null, { materialOrderCutOff: true }), null)
  // Not loaded: no reminder. Loaded with nothing stored: the defaults.
  assert.equal(plan({ role: 'admin' }, null), null)
  assert.equal(materialCutOffReminderPlan({ user: { role: 'admin' } }), null)
  assert.deepEqual(plan({ role: 'admin' }, {}), { title: 'Material order cut off', body: 'Material order cut off', hour: 16, minute: 0, isoWeekdays: [1, 2, 3, 4, 5] })
  // The user level decides, not one flag.
  assert.ok(plan({ role: 'admin', adminAccess: true, operativeMode: true }, {}))
  assert.ok(plan({ email: 'no-level@x.test' }, {}))
  assert.equal(plan({ role: 'operative', manager: true }, {}), null)
})

const pat = { id: 'U-OP', email: 'pat@x.test', displayName: 'Pat Lee', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['old-lm'] }
const patTwo = { ...pat, id: 'U-OP2' }
const lou = { id: 'U-LM', email: 'lm@x.test', displayName: 'Lou', isActive: true, role: 'manager', formerUserIds: ['OLD-LM'] }
const row = { id: 'R1', email: 'pat@x.test', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { q1: '2026-05-31T09:00:00.000Z' } }

test('P243: qualification reminders 3 months, 1 month, 1 week and 1 day before, 09:00 organisation time, past ones left out', () => {
  const run = (nowMs: number, viewer: typeof pat | typeof lou = pat) =>
    qualificationExpiryReminders({ viewer, people: [pat, patTwo, lou], operatives: [row], nowMs, timeZone: zone })
  const own = run(Date.UTC(2026, 0, 1))
  assert.deepEqual(own.map((r) => [r.window, new Date(r.fireAtMs).toISOString()]), [
    ['3m', '2026-02-28T09:00:00.000Z'],
    ['1m', '2026-04-30T08:00:00.000Z'],
    ['1w', '2026-05-24T08:00:00.000Z'],
    ['1d', '2026-05-30T08:00:00.000Z'],
  ])
  assert.equal(own[0].title, 'Qualification expiring in 3 months')
  assert.equal(own[0].body, 'IPAF expires on 31 May 2026. Please renew before the expiry date.')
  assert.equal(own[0].key, 'r1-q1-3m-op')
  assert.deepEqual(run(own[1].fireAtMs).map((r) => r.window), ['1w', '1d'])
  // Lou line-manages Pat under an old id; Pat's two users documents give one set.
  const managed = run(Date.UTC(2026, 0, 1), lou)
  assert.equal(managed.length, 4)
  assert.equal(managed[0].body, 'Pat Lee: IPAF expires on 31 May 2026.')
})

test('1.200.0: a visitor whose entry stands on the address this company gave them is reminded, and so is their line manager', () => {
  const visitor = { ...pat, email: 'pat@home-company.test', assignedManagerUserIds: ['U-LM'] }
  const run = (viewer: typeof pat | typeof lou, emailClaims?: Record<string, string>) =>
    qualificationExpiryReminders({ viewer, people: [visitor, lou], operatives: [row], nowMs: Date.UTC(2026, 0, 1), timeZone: zone, emailClaims }).length
  assert.deepEqual([run(visitor), run(lou)], [0, 0])
  assert.deepEqual([run(visitor, { 'pat@x.test': 'U-OP' }), run(lou, { 'pat@x.test': 'U-OP' })], [4, 4])
  assert.equal(run(lou, { 'pat@x.test': 'U-ELSE' }), 0)
})

test('P243: no reminders from an inactive row, for an inactive person, or for someone else\'s report', () => {
  const now = Date.UTC(2026, 0, 1)
  assert.deepEqual(qualificationExpiryReminders({ viewer: pat, people: [pat], operatives: [{ ...row, isActive: false }], nowMs: now, timeZone: zone }), [])
  assert.deepEqual(qualificationExpiryReminders({ viewer: lou, people: [{ ...pat, isActive: false }, lou], operatives: [row], nowMs: now, timeZone: zone }), [])
  assert.deepEqual(qualificationExpiryReminders({ viewer: { ...lou, id: 'U-OTHER', formerUserIds: [], email: 'o@x.test' }, people: [pat, lou], operatives: [row], nowMs: now, timeZone: zone }), [])
})

test('P243: a deadline\'s reminder and due-morning notices at 08:00 organisation time, naming the due day', () => {
  const deadline = { title: 'First fix', location: 'Level 2', status: 'inProgress', dueDayKey: '2026-03-30', reminderDaysBefore: 2 }
  const notices = deadlineReminderNotices({ deadline, jobName: 'Lancelot Place', timeZone: zone })
  assert.deepEqual(notices, [
    { type: 'deadline_reminder', title: 'Deadline reminder', message: 'Lancelot Place · Level 2: First fix is due 30 Mar', fireAtMs: Date.parse('2026-03-28T08:00:00Z'), endsAtMs: Date.parse('2026-03-30T07:00:00Z') },
    { type: 'deadline_due', title: 'Deadline due today', message: 'Lancelot Place · Level 2: First fix', fireAtMs: Date.parse('2026-03-30T07:00:00Z'), endsAtMs: Date.parse('2026-03-30T23:00:00Z') },
  ])
  assert.deepEqual(deadlineReminderNotices({ deadline: { ...deadline, status: 'complete' }, timeZone: zone }), [])
  assert.deepEqual(deadlineReminderNotices({ deadline: { ...deadline, dueDayKey: null, dueMs: null }, timeZone: zone }), [])
  assert.deepEqual(deadlineReminderNotices({ deadline: { ...deadline, reminderDaysBefore: null, location: null }, timeZone: zone }).map((n) => n.message), ['First fix'])
})

test('P243: a line manager\'s reminder names the person as every notice does', () => {
  const run = (person: object, extra: object = {}) =>
    qualificationExpiryReminders({
      viewer: lou,
      people: [{ id: 'U-X', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['U-LM'], ...person } as never, lou],
      operatives: [{ ...row, ...extra }],
      nowMs: Date.UTC(2026, 0, 1),
      timeZone: zone,
    }).map((r) => r.body)[0]
  assert.equal(run({ firstName: 'Pat', surname: 'Lee', email: 'pat@x.test' }), 'Pat Lee: IPAF expires on 31 May 2026.')
  assert.equal(run({ email: 'pat@x.test' }), 'pat@x.test: IPAF expires on 31 May 2026.')
  assert.equal(run({}, { email: null, linkedUserId: 'U-X' }), 'Someone: IPAF expires on 31 May 2026.')
})

test('P243: reminders keep the organisation clock on 25 October and in New York', () => {
  const fires = (expiry: string, timeZone: string) =>
    qualificationExpiryReminders({
      viewer: pat, people: [pat], operatives: [{ ...row, qualificationExpiryDates: { Q1: expiry } }], nowMs: Date.UTC(2026, 9, 10), timeZone,
    }).map((r) => [r.window, r.expiryDayKey, new Date(r.fireAtMs).toISOString()])
  assert.deepEqual(fires('2026-10-26T00:00:00.000Z', zone), [
    ['1w', '2026-10-26', '2026-10-19T08:00:00.000Z'],
    ['1d', '2026-10-26', '2026-10-25T09:00:00.000Z'],
  ])
  // 04:30 UTC on 2 November is still 1 November in New York, whose clocks go back that night.
  assert.deepEqual(fires('2026-11-02T04:30:00.000Z', 'America/New_York'), [
    ['1w', '2026-11-01', '2026-10-25T13:00:00.000Z'],
    ['1d', '2026-11-01', '2026-10-31T13:00:00.000Z'],
  ])
  const due = (deadline: object, timeZone: string) =>
    deadlineReminderNotices({ deadline: { title: 'First fix', status: 'inProgress', ...deadline }, timeZone }).map((n) => [n.message, new Date(n.fireAtMs).toISOString()])
  assert.deepEqual(due({ dueDayKey: '2026-10-26', reminderDaysBefore: 1 }, zone), [
    ['First fix is due 26 Oct', '2026-10-25T08:00:00.000Z'],
    ['First fix', '2026-10-26T08:00:00.000Z'],
  ])
  assert.deepEqual(due({ dueMs: Date.UTC(2026, 10, 3, 4, 30), reminderDaysBefore: 2 }, 'America/New_York'), [
    ['First fix is due 2 Nov', '2026-10-31T12:00:00.000Z'],
    ['First fix', '2026-11-02T13:00:00.000Z'],
  ])
})

test('1.157.0: a line manager\'s reminders fold the people once and find the same rows', () => {
  const roster = [
    { id: 'U1', email: 'pat@x.test' },
    { id: 'u2', email: ' PAT@x.test ' },
    { id: 'u3', email: '' },
  ]
  const operatives = [
    { id: 'o1', email: 'pat@x.test' },
    { id: 'o2', email: '', linkedUserId: 'u3' },
    { id: 'o3', email: 'someone@x.test' },
    { id: 'o4', email: 'pat@x.test', firstName: 'Placeholder' },
  ]
  const rowsOf = operativeRowsByPerson({ operatives, roster })
  for (const person of roster) {
    assert.deepEqual(rowsOf(person.id), operativeRowsForPerson({ person, operatives, roster }), person.id)
  }
  assert.deepEqual(rowsOf('u1').map((row) => row.id), ['o1'])
  assert.deepEqual(rowsOf('u3').map((row) => row.id), ['o2'])
  assert.deepEqual(rowsOf(''), [])
})
