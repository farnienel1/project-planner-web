/**
 * Who waits for whose pay: a screen that waits for one person's pay (Weekly report, Payrun Snapshot, User Timesheets and
 * its Export, Overtime) lists nobody whose pay is never read for the signed-in person, so no wait can last for ever.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canOpenWeeklyReport, overtimeUserSubjects, payProfileReadPlan, weeklyReportGenerateCheck } from '../canonical/index.ts'
import { userTimesheetSubjectIds } from '../permissions.ts'
import { exportedTimesheetRosterGroups } from '../timesheets/timesheetWeekUtils.ts'
import type { User } from '../../types/index.ts'

const HERE = 'org-b'
const person = (id: string, level: 'admin' | 'manager' | 'operative', over: Record<string, unknown> = {}) =>
  ({
    id, email: `${id}@x.test`, firstName: id, surname: 'Lee', role: level, isActive: true, passwordSet: true, organizationId: HERE, formerUserIds: [],
    permissions: level === 'admin' ? { adminAccess: true } : level === 'manager' ? { manager: true } : { operativeMode: true },
    ...over,
  }) as unknown as User

const viewers: Array<[string, User, string[], boolean]> = [
  ['admin', person('v', 'admin'), [], true],
  ['manager with the Operatives toggle', person('v', 'manager', { permissions: { manager: true, operatives: true } }), [], false],
  ['manager without it', person('v', 'manager'), [], false],
  ['line manager of some', person('v', 'manager'), ['v'], false],
  ['line manager under an older id', person('v', 'manager', { formerUserIds: ['old'] }), ['old'], false],
  ['operative', person('v', 'operative'), [], false],
]

test('nobody is listed where their pay is waited for unless it is read for the signed-in person', () => {
  for (const [name, viewer, managers, opensReport] of viewers) {
    const visitor = { organizationId: 'org-a' }
    const roster = [
      viewer,
      person('visiting operative', 'operative', visitor),
      person('visiting manager', 'manager', visitor),
      person('own visiting operative', 'operative', { ...visitor, assignedManagerUserIds: managers }),
      person('own visiting manager', 'manager', { ...visitor, assignedManagerUserIds: managers }),
      person('own visitor who left', 'manager', { ...visitor, assignedManagerUserIds: managers, isActive: false }),
    ]
    const plan = payProfileReadPlan(viewer as never, roster as never, roster as never)
    const read = (id: string) => plan.kind === 'all' || plan.ids.includes(id)
    const waitedFor = [
      ...userTimesheetSubjectIds(viewer, roster),
      ...exportedTimesheetRosterGroups(viewer, roster).flat().map((row) => row.id),
      ...overtimeUserSubjects(viewer as never, roster as never),
    ]
    assert.deepEqual(waitedFor.filter((id) => !read(id)), [], name)
    if (managers.length > 0) assert.equal(waitedFor.includes('own visiting operative'), true, name)

    // The Weekly report and the Payrun Snapshot: admins only, and an admin reads everybody's pay.
    assert.equal(canOpenWeeklyReport(viewer), opensReport, name)
    assert.equal(plan.kind === 'all', opensReport, name)
    const check = weeklyReportGenerateCheck({
      viewer, periodChosen: true, organizationPayStatus: 'ready', bankHolidaysLoaded: true, buildFailed: false,
      people: [{ name: 'Sam', status: 'loading' }],
    })
    assert.equal(check.reason, opensReport ? 'peoplePay' : 'access', name)
  }
})
