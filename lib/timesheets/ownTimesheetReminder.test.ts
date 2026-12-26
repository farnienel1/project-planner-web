/**
 * A person who uses only the website gets their own "submit your timesheet" reminder from their own browser. The security
 * rules refuse anybody but an admin a read of an inbox row that is not there yet; that refusal is "not there", as on the
 * iPhone, and never "already sent".
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { User } from '../../types/index.ts'
import { timesheetSubmissionNoticeDedupKey } from '../canonical/index.ts'
import { syntheticUuidFromKey } from '../ios-parity/uuid.ts'
import { loadWithFakeFirestore, missingRefused, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'

const { deliverDueTimesheetSubmissionReminders: deliver } = loadWithFakeFirestore<typeof import('./deliverTimesheetSubmissionReminders.ts')>(
  '../timesheets/deliverTimesheetSubmissionReminders.ts'
)
const ORG = 'org-1'
const ROWS = `organizations/${ORG}/notifications`
const sam = { id: 'u-sam', firstName: 'Sam', surname: 'Test', email: 'sam@x.test', role: 'operative', isActive: true, organizationId: ORG, employmentType: 'self_employed' } as unknown as User
const DUE = new Date('2026-10-17T08:00:00+01:00')
const start = () => {
  resetFirestore({
    [`organizations/${ORG}`]: {
      name: 'Firm', countryCode: 'GB',
      invoicing: {
        paymentRunMode: 'date_ranges', paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }], paymentDates: [20, 5],
        timesheetSubmission: [{ enabled: true }, { enabled: true }],
      },
    },
  })
  signInAs(sam.id)
}
const rows = () => writes.filter((write) => write.path.startsWith(ROWS)).map((write) => write.data as Record<string, unknown>)

test('no answer sends nothing yet; a refused read of a row that is not there sends it, once', async () => {
  start()
  missingRefused.add(ROWS)
  assert.equal(await deliver(ORG, [sam], new Date('2026-10-17T07:59:00+01:00')), 0, 'not due yet')

  assert.equal(await deliver(ORG, [sam], DUE), 1)
  assert.deepEqual(rows().map((row) => [row.type, row.userId, row.actorUserId]), [['timesheet_submission_reminder', 'u-sam', undefined]])
  // The same tab an hour later, and the same person's other browser, whose read finds the row.
  assert.equal(await deliver(ORG, [sam], new Date(DUE.getTime() + 3_600_000)), 0)
  assert.equal(rows().length, 1)
})

test('without a connection nothing is sent, and the next run tries again', async () => {
  start()
  const ann = { ...sam, id: 'u-ann' }
  const key = timesheetSubmissionNoticeDedupKey({ organizationId: ORG, paymentDayKey: '2026-10-20', runIndex: 0, userId: ann.id })
  const row = `${ROWS}/${await syntheticUuidFromKey(key)}`
  unreadable.add(row)
  assert.equal(await deliver(ORG, [ann], DUE), 0)
  unreadable.clear()
  assert.equal(await deliver(ORG, [ann], DUE), 1)
  assert.equal(store.get(row)?.userId, 'u-ann')
})

test('an open page looks again every hour', () => {
  const shell = readFileSync(new URL('../../components/shell/AppShell.tsx', import.meta.url), 'utf8')
  assert.match(shell, /setInterval\(send, 60_000\)/)
  assert.match(shell, /Math\.floor\(Date\.now\(\) \/ 3_600_000\)/)
})
